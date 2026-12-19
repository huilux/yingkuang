use super::{ExportItem, ExportRequest};
use std::sync::{
    Arc, Mutex,
    atomic::{AtomicBool, Ordering},
};

/// The webview awaits a small reservation before sending a large payload.
/// An abandoned reservation (e.g. serialization failure) can be superseded.
/// Only the blocking worker can release a slot once it has started.
pub(super) struct Tasks(Mutex<Option<Task>>);

struct Task {
    id: Option<String>,
    running: bool,
    cancelled: Arc<AtomicBool>,
    staged: Vec<ExportItem>,
}

pub(super) struct Worker<'a> {
    owner: &'a Tasks,
    pub(super) cancelled: Arc<AtomicBool>,
}

const BUSY: &str = "已有导出或预览正在运行";

impl Tasks {
    pub(super) const fn new() -> Self {
        Self(Mutex::new(None))
    }

    pub(super) fn reserve(&self, id: String) -> Result<(), String> {
        if id.is_empty() || id.len() > 128 {
            return Err("导出任务标识无效".into());
        }
        let mut slot = self.0.lock().unwrap();
        if let Some(task) = slot.as_ref() {
            if task.running {
                return Err(BUSY.into());
            }
            if task.id.as_ref() == Some(&id) {
                return Ok(());
            }
        }
        *slot = Some(Task {
            id: Some(id),
            running: false,
            cancelled: Arc::default(),
            staged: Vec::new(),
        });
        Ok(())
    }

    pub(super) fn stage(
        &self,
        id: &str,
        offset: usize,
        items: Vec<ExportItem>,
    ) -> Result<(), String> {
        let mut slot = self.0.lock().unwrap();
        let task = slot
            .as_mut()
            .filter(|task| task.id.as_deref() == Some(id) && !task.running)
            .ok_or("导出任务已过期，请重新开始")?;
        if task.cancelled.load(Ordering::SeqCst) {
            return Err("已停止导出".into());
        }
        if items.is_empty() || items.len() > 64 || task.staged.len() != offset {
            return Err("导出数据顺序有误，请重新开始".into());
        }
        task.staged.extend(items);
        Ok(())
    }

    pub(super) fn start(&self, id: Option<&str>) -> Result<Worker<'_>, String> {
        self.claim(id, None)
    }

    pub(super) fn start_request(
        &self,
        id: Option<&str>,
        request: &mut ExportRequest,
        item_count: Option<usize>,
    ) -> Result<Worker<'_>, String> {
        if let Some(count) = item_count {
            if id.is_none() || count == 0 || !request.items.is_empty() {
                return Err("导出数据不完整，请重新开始".into());
            }
            self.claim(id, Some((&mut request.items, count)))
        } else {
            self.start(id)
        }
    }

    fn claim(
        &self,
        id: Option<&str>,
        transfer: Option<(&mut Vec<ExportItem>, usize)>,
    ) -> Result<Worker<'_>, String> {
        let mut slot = self.0.lock().unwrap();
        if slot.as_ref().is_some_and(|task| task.running) {
            return Err(BUSY.into());
        }
        // One-shot previews and standalone exports have no cancellation id.
        let task = match id {
            None => slot.insert(Task {
                id: None,
                running: true,
                cancelled: Arc::default(),
                staged: Vec::new(),
            }),
            Some(id) => slot
                .as_mut()
                .filter(|task| task.id.as_deref() == Some(id))
                .ok_or("导出任务已过期，请重新开始")?,
        };
        // Claim all items at once. Name reservations, version checks and
        // error limits must span the entire job, including slice boundaries.
        if task.staged.len() != transfer.as_ref().map_or(0, |(_, count)| *count) {
            return Err("导出数据不完整，请重新开始".into());
        }
        if let Some((items, _)) = transfer {
            *items = std::mem::take(&mut task.staged);
        }
        task.running = true;
        Ok(Worker {
            owner: self,
            cancelled: Arc::clone(&task.cancelled),
        })
    }

    pub(super) fn cancel(&self, id: &str) {
        let mut slot = self.0.lock().unwrap();
        if let Some(task) = slot.as_mut().filter(|task| task.id.as_deref() == Some(id)) {
            task.cancelled.store(true, Ordering::SeqCst);
            task.staged.clear();
        }
    }
}

impl Drop for Worker<'_> {
    fn drop(&mut self) {
        *self.owner.0.lock().unwrap() = None;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancel_before_delivery_survives_claim_and_does_not_poison_the_next_job() {
        let tasks = Tasks::new();
        tasks.reserve("first".into()).unwrap();
        tasks.cancel("first");
        tasks.reserve("first".into()).unwrap();
        let worker = tasks.start(Some("first")).unwrap();
        assert!(worker.cancelled.load(Ordering::SeqCst));
        assert!(tasks.reserve("second".into()).is_err());
        assert!(tasks.start(None).is_err());
        drop(worker);
        tasks.reserve("second".into()).unwrap();
        tasks.cancel("first");
        let next = tasks.start(Some("second")).unwrap();
        tasks.cancel("first");
        assert!(!next.cancelled.load(Ordering::SeqCst));
        tasks.cancel("second");
        assert!(next.cancelled.load(Ordering::SeqCst));
    }

    #[test]
    fn abandoned_payload_cannot_claim_a_new_reservation_or_a_preview() {
        let tasks = Tasks::new();
        tasks.reserve("abandoned".into()).unwrap();
        tasks.reserve("new".into()).unwrap();
        assert!(tasks.start(Some("abandoned")).is_err());
        drop(tasks.start(Some("new")).unwrap());
        assert!(tasks.start(Some("new")).is_err());
        let preview = tasks.start(None).unwrap();
        tasks.cancel("abandoned");
        assert!(!preview.cancelled.load(Ordering::SeqCst));
        assert!(tasks.start(None).is_err());
    }
}
