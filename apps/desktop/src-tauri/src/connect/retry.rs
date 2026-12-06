use super::error::{ConnectError, ErrorKind};
use std::future::Future;
use std::time::Duration;

/// When and how often a failed call is tried again.
#[derive(Debug, Clone, Copy)]
pub struct RetryPolicy {
    /// Total tries, the first one included.
    pub attempts: u32,
    pub base: Duration,
    /// Longest single wait. A server asking for more than this is not waited for.
    pub cap: Duration,
}

impl Default for RetryPolicy {
    fn default() -> Self {
        Self {
            attempts: 3,
            base: Duration::from_millis(500),
            cap: Duration::from_secs(8),
        }
    }
}

impl RetryPolicy {
    /// The wait before try `attempt + 1`, or `None` to give up. `roll` is a random number in
    /// [0, 1). Decision (code): full jitter, so many clients hitting one limit spread out.
    pub fn delay(&self, attempt: u32, retry_after: Option<Duration>, roll: f64) -> Option<Duration> {
        if attempt + 1 >= self.attempts {
            return None;
        }
        if let Some(asked) = retry_after {
            return (asked <= self.cap).then_some(asked);
        }
        let ceiling = self
            .base
            .saturating_mul(1u32 << attempt.min(16))
            .min(self.cap);
        Some(ceiling.mul_f64(roll.clamp(0.0, 1.0)))
    }
}

pub fn is_retryable(kind: ErrorKind) -> bool {
    matches!(kind, ErrorKind::Transient | ErrorKind::RateLimited)
}

/// Runs `op` until it succeeds, fails in a way retrying cannot fix, or the policy gives up.
/// Only wrap calls that are safe to repeat.
pub async fn with_retry<T, F, Fut>(policy: RetryPolicy, mut op: F) -> Result<T, ConnectError>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<T, ConnectError>>,
{
    let mut attempt = 0;
    loop {
        let err = match op().await {
            Ok(value) => return Ok(value),
            Err(err) => err,
        };
        if !is_retryable(err.kind()) {
            return Err(err);
        }
        let Some(wait) = policy.delay(attempt, err.retry_after(), rand::random()) else {
            return Err(err);
        };
        log::info!("Retrying in {} ms after: {err}", wait.as_millis());
        tokio::time::sleep(wait).await;
        attempt += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU32, Ordering};

    fn quick() -> RetryPolicy {
        RetryPolicy {
            attempts: 3,
            base: Duration::ZERO,
            cap: Duration::from_secs(1),
        }
    }

    fn http(status: u16) -> ConnectError {
        ConnectError::Http {
            provider: "test".into(),
            status,
            message: String::new(),
            retry_after: None,
        }
    }

    #[test]
    fn delay_gives_up_after_the_last_attempt() {
        assert_eq!(RetryPolicy::default().delay(2, None, 0.5), None);
    }

    #[test]
    fn delay_stays_under_the_cap() {
        let policy = RetryPolicy::default();
        assert!(policy.delay(1, None, 0.999).is_some_and(|d| d <= policy.cap));
    }

    #[test]
    fn delay_honours_a_short_retry_after() {
        let asked = Duration::from_secs(2);
        assert_eq!(RetryPolicy::default().delay(0, Some(asked), 0.1), Some(asked));
    }

    #[test]
    fn delay_refuses_a_retry_after_longer_than_the_cap() {
        let asked = Duration::from_secs(60);
        assert_eq!(RetryPolicy::default().delay(0, Some(asked), 0.1), None);
    }

    #[tokio::test]
    async fn transient_failures_are_retried_until_success() {
        let calls = AtomicU32::new(0);
        let result = with_retry(quick(), || async {
            match calls.fetch_add(1, Ordering::SeqCst) {
                0 | 1 => Err(http(503)),
                _ => Ok("done"),
            }
        })
        .await;
        assert_eq!(result.ok(), Some("done"));
    }

    #[tokio::test]
    async fn permanent_failures_are_not_retried() {
        let calls = AtomicU32::new(0);
        let _ = with_retry(quick(), || async {
            calls.fetch_add(1, Ordering::SeqCst);
            Err::<(), _>(http(401))
        })
        .await;
        assert_eq!(calls.load(Ordering::SeqCst), 1);
    }
}
