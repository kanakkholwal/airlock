use std::collections::HashMap;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager};
use tokio::sync::{OwnedSemaphorePermit, Semaphore};

/// Calls one provider may have in flight at once, across every automation and job.
const NET_PER_PROVIDER: usize = 4;

/// Where a piece of work runs. Decision (architecture): work on this computer's GPU runs one at a
/// time (a 4 GB card fits one model); calls to a provider run side by side up to a limit, so a
/// slow cloud step never waits behind a local summary or the reverse.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Lane {
    Gpu,
    Net(String),
}

pub struct Lanes {
    gpu: Arc<Semaphore>,
    net: Mutex<HashMap<String, Arc<Semaphore>>>,
}

impl Lanes {
    fn new() -> Self {
        Self {
            gpu: Arc::new(Semaphore::new(1)),
            net: Mutex::new(HashMap::new()),
        }
    }

    fn semaphore(&self, lane: &Lane) -> Arc<Semaphore> {
        match lane {
            Lane::Gpu => Arc::clone(&self.gpu),
            Lane::Net(provider) => {
                let mut net = self.net.lock().unwrap_or_else(|p| p.into_inner());
                Arc::clone(
                    net.entry(provider.clone())
                        .or_insert_with(|| Arc::new(Semaphore::new(NET_PER_PROVIDER))),
                )
            }
        }
    }

    /// Waits for a turn on the lane. The turn ends when the permit drops.
    pub async fn enter(&self, lane: &Lane) -> Result<OwnedSemaphorePermit, String> {
        self.semaphore(lane)
            .acquire_owned()
            .await
            .map_err(|_| "The work queue was shut down.".to_string())
    }
}

pub fn manage(app: &AppHandle) {
    app.manage(Lanes::new());
}

/// Waits for a turn on `lane` using the app's shared lanes.
pub async fn enter(app: &AppHandle, lane: &Lane) -> Result<OwnedSemaphorePermit, String> {
    let lanes = app
        .try_state::<Lanes>()
        .ok_or("The work queue is not ready.")?;
    lanes.enter(lane).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn the_gpu_lane_admits_one_at_a_time() {
        let lanes = Lanes::new();
        let _first = lanes.enter(&Lane::Gpu).await.expect("first turn");
        assert_eq!(lanes.gpu.available_permits(), 0);
    }

    #[tokio::test]
    async fn providers_have_separate_net_lanes() {
        let lanes = Lanes::new();
        let _a = lanes.enter(&Lane::Net("a".into())).await.expect("turn");
        let b = lanes.semaphore(&Lane::Net("b".into()));
        assert_eq!(b.available_permits(), NET_PER_PROVIDER);
    }
}
