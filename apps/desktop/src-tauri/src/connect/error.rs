use std::time::Duration;

/// How a failure should be treated by retries, fallbacks and the screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ErrorKind {
    /// Worth trying again soon: network trouble, a timeout, a server error.
    Transient,
    RateLimited,
    /// The key is wrong or expired.
    Auth,
    /// The key works but lacks this permission, or the plan does not include it.
    Denied,
    NotFound,
    /// The request or the answer was malformed; trying again will not help.
    Invalid,
}

#[derive(Debug, thiserror::Error)]
pub enum ConnectError {
    #[error("{provider} could not be reached: {source}")]
    Network {
        provider: String,
        #[source]
        source: reqwest::Error,
    },
    #[error("{provider} answered {status}: {message}")]
    Http {
        provider: String,
        status: u16,
        message: String,
        retry_after: Option<Duration>,
    },
    #[error("{0}")]
    Invalid(String),
    #[error("The system key store failed: {0}")]
    Secrets(String),
    #[error("Connections could not be saved: {0}")]
    Store(String),
    #[error("No connection named {0}")]
    UnknownConnection(String),
}

impl ConnectError {
    pub fn kind(&self) -> ErrorKind {
        match self {
            Self::Network { source, .. } if source.is_decode() || source.is_builder() => {
                ErrorKind::Invalid
            }
            Self::Network { .. } => ErrorKind::Transient,
            Self::Http { status, .. } => classify(*status),
            Self::Invalid(_) | Self::Secrets(_) | Self::Store(_) => ErrorKind::Invalid,
            Self::UnknownConnection(_) => ErrorKind::NotFound,
        }
    }

    pub fn retry_after(&self) -> Option<Duration> {
        match self {
            Self::Http { retry_after, .. } => *retry_after,
            _ => None,
        }
    }
}

/// Maps an HTTP status to how the failure is handled.
pub fn classify(status: u16) -> ErrorKind {
    match status {
        401 => ErrorKind::Auth,
        403 => ErrorKind::Denied,
        404 => ErrorKind::NotFound,
        429 => ErrorKind::RateLimited,
        408 | 425 | 500..=599 => ErrorKind::Transient,
        _ => ErrorKind::Invalid,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn server_errors_are_transient() {
        assert_eq!(classify(503), ErrorKind::Transient);
    }

    #[test]
    fn too_many_requests_is_rate_limited() {
        assert_eq!(classify(429), ErrorKind::RateLimited);
    }

    #[test]
    fn missing_permission_is_denied_not_auth() {
        assert_eq!(classify(403), ErrorKind::Denied);
    }

    #[test]
    fn bad_request_is_invalid() {
        assert_eq!(classify(400), ErrorKind::Invalid);
    }
}
