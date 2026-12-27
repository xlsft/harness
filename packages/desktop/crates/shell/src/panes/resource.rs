use std::rc::Rc;

use gpui::{Context, Task};

/// One pane-owned operation. The pane chooses the request and owns any retry.
pub(crate) struct Resource<T> {
    data: Option<T>,
    revision: u64,
    error: Option<String>,
    pending: Option<(Rc<()>, Task<()>)>,
}

impl<T> Default for Resource<T> {
    fn default() -> Self {
        Self {
            data: None,
            revision: 0,
            error: None,
            pending: None,
        }
    }
}

impl<T: 'static> Resource<T> {
    /// Borrow the most recent successful response.
    pub(crate) fn data(&self) -> Option<&T> {
        self.data.as_ref()
    }

    /// Revision of the last accepted snapshot. Failed or unchanged reads retain it.
    pub(crate) fn revision(&self) -> u64 {
        self.revision
    }

    /// Transfer a completed response to the pane, for example to append a page.
    pub(crate) fn take(&mut self) -> Option<T> {
        self.data.take()
    }

    /// The service's translated failure, cleared on the next request.
    pub(crate) fn error(&self) -> Option<&str> {
        self.error.as_deref()
    }

    /// Whether an operation is in flight for this resource.
    pub(crate) fn loading(&self) -> bool {
        self.pending.is_some()
    }

    /// Drop the owned GPUI task without discarding an existing response.
    pub(crate) fn cancel(&mut self) {
        self.pending = None;
    }

    /// Invalidate all state when changing the session, selection or filter.
    pub(crate) fn clear(&mut self) {
        self.cancel();
        self.data = None;
        self.error = None;
    }

    /// Replace the current request and discard any data from a previous selection.
    pub(crate) fn load<V: 'static>(
        &mut self,
        cx: &mut Context<V>,
        select: impl FnOnce(&mut V) -> &mut Self + 'static,
        request: impl Future<Output = Result<T, String>> + 'static,
    ) {
        self.clear();
        self.refresh(cx, select, request);
    }

    /// Run a follow-up on the owner only after a successful, still-current request.
    pub(crate) fn load_then<V: 'static>(
        &mut self,
        cx: &mut Context<V>,
        select: impl FnOnce(&mut V) -> &mut Self + 'static,
        request: impl Future<Output = Result<T, String>> + 'static,
        success: impl FnOnce(&mut V, &mut Context<V>) + 'static,
    ) {
        self.clear();
        self.refresh_then(cx, select, request, success);
    }

    /// Preserve prior data on failure and notify the owner only on success.
    pub(crate) fn refresh_then<V: 'static>(
        &mut self,
        cx: &mut Context<V>,
        select: impl FnOnce(&mut V) -> &mut Self + 'static,
        request: impl Future<Output = Result<T, String>> + 'static,
        success: impl FnOnce(&mut V, &mut Context<V>) + 'static,
    ) {
        self.refresh_if_then(cx, select, request, |_| true, success);
    }

    /// Refresh the same selection while retaining its data on failure.
    pub(crate) fn refresh<V: 'static>(
        &mut self,
        cx: &mut Context<V>,
        select: impl FnOnce(&mut V) -> &mut Self + 'static,
        request: impl Future<Output = Result<T, String>> + 'static,
    ) {
        self.refresh_if(cx, select, request, |_| true);
    }

    /// Preserve the last result when the service acknowledges an unchanged revision.
    pub(crate) fn refresh_if<V: 'static>(
        &mut self,
        cx: &mut Context<V>,
        select: impl FnOnce(&mut V) -> &mut Self + 'static,
        request: impl Future<Output = Result<T, String>> + 'static,
        changed: impl FnOnce(&T) -> bool + 'static,
    ) {
        self.refresh_if_then(cx, select, request, changed, |_, _| {});
    }

    /// Check for a changed response before notifying the owner of a successful refresh.
    pub(crate) fn refresh_if_then<V: 'static>(
        &mut self,
        cx: &mut Context<V>,
        select: impl FnOnce(&mut V) -> &mut Self + 'static,
        request: impl Future<Output = Result<T, String>> + 'static,
        changed: impl FnOnce(&T) -> bool + 'static,
        success: impl FnOnce(&mut V, &mut Context<V>) + 'static,
    ) {
        self.start(cx, select, request, changed, move |owner, cx, succeeded| {
            if succeeded {
                success(owner, cx);
            }
        });
    }

    /// Reconcile the owner after either outcome, excluding cancelled or replaced requests.
    pub(crate) fn load_finally<V: 'static>(
        &mut self,
        cx: &mut Context<V>,
        select: impl FnOnce(&mut V) -> &mut Self + 'static,
        request: impl Future<Output = Result<T, String>> + 'static,
        complete: impl FnOnce(&mut V, &mut Context<V>) + 'static,
    ) {
        self.clear();
        self.refresh_finally(cx, select, request, complete);
    }

    /// Keep the last response on failure while reconciling dependent reads on either outcome.
    pub(crate) fn refresh_finally<V: 'static>(
        &mut self,
        cx: &mut Context<V>,
        select: impl FnOnce(&mut V) -> &mut Self + 'static,
        request: impl Future<Output = Result<T, String>> + 'static,
        complete: impl FnOnce(&mut V, &mut Context<V>) + 'static,
    ) {
        self.start(
            cx,
            select,
            request,
            |_| true,
            move |owner, cx, _| complete(owner, cx),
        );
    }

    fn start<V: 'static>(
        &mut self,
        cx: &mut Context<V>,
        select: impl FnOnce(&mut V) -> &mut Self + 'static,
        request: impl Future<Output = Result<T, String>> + 'static,
        changed: impl FnOnce(&T) -> bool + 'static,
        complete: impl FnOnce(&mut V, &mut Context<V>, bool) + 'static,
    ) {
        self.cancel();
        self.error = None;
        let token = Rc::new(());
        let active = Rc::downgrade(&token);
        let task = cx.spawn(async move |owner, cx| {
            let result = request.await;
            let _ = owner.update(cx, |owner, cx| {
                // A keyed row may have disappeared. Check its lifetime before indexing.
                let Some(current) = active.upgrade() else {
                    return;
                };
                let resource = select(owner);
                // A replaced resource may occupy the same slot by the time the result arrives.
                if !resource
                    .pending
                    .as_ref()
                    .is_some_and(|(id, _)| Rc::ptr_eq(id, &current))
                {
                    return;
                }
                resource.pending = None;
                let succeeded = result.is_ok();
                match result {
                    Ok(response) => {
                        if changed(&response) {
                            resource.revision = resource.revision.wrapping_add(1);
                            resource.data = Some(response);
                        }
                    }
                    Err(error) => resource.error = Some(error),
                }
                complete(owner, cx, succeeded);
                cx.notify();
            });
        });
        self.pending = Some((token, task));
        cx.notify();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{AppContext, TestAppContext};

    #[derive(Default)]
    struct Pane {
        value: Resource<usize>,
        completed: usize,
    }

    fn value(pane: &mut Pane) -> &mut Resource<usize> {
        &mut pane.value
    }

    #[gpui::test]
    fn retry_publishes_only_success_and_resets_error(cx: &mut TestAppContext) {
        let pane = cx.new(|cx| {
            let mut pane = Pane::default();
            pane.value
                .load_then(cx, value, async { Err("offline".into()) }, |_, _| {
                    panic!("failed request ran success callback")
                });
            assert!(pane.value.loading());
            pane
        });
        cx.run_until_parked();
        pane.update(cx, |pane, cx| {
            assert_eq!(pane.value.error(), Some("offline"));
            assert!(!pane.value.loading());
            pane.value.load_then(cx, value, async { Ok(7) }, |pane, _| {
                assert_eq!(pane.value.take(), Some(7));
                assert!(pane.value.data().is_none());
                assert!(!pane.value.loading());
                pane.completed += 1;
            });
            assert_eq!(pane.value.error(), None);
        });
        cx.run_until_parked();
        pane.read_with(cx, |pane, _| assert_eq!(pane.completed, 1));
    }

    #[gpui::test]
    fn superseding_a_selection_cancels_the_old_reader_and_callback(cx: &mut TestAppContext) {
        let (sender, receiver) = async_channel::bounded(1);
        let pane = cx.new(|_| Pane::default());
        pane.update(cx, |pane, cx| {
            pane.value.load_then(
                cx,
                value,
                async move { Ok(receiver.recv().await.unwrap()) },
                |_, _| panic!("stale callback"),
            );
        });
        cx.run_until_parked();
        sender.try_send(1).unwrap();
        pane.update(cx, |pane, cx| {
            pane.value.load(cx, value, async { Ok(2) });
        });
        cx.run_until_parked();
        assert!(sender.is_closed());
        pane.read_with(cx, |pane, _| assert_eq!(pane.value.data(), Some(&2)));
    }

    #[gpui::test]
    fn dropping_the_pane_releases_its_pending_reader(cx: &mut TestAppContext) {
        let (sender, receiver) = async_channel::bounded(1);
        let pane = cx.new(|_| Pane::default());
        pane.update(cx, |pane, cx| {
            pane.value
                .load(cx, value, async move { Ok(receiver.recv().await.unwrap()) });
        });
        cx.run_until_parked();
        assert!(!sender.is_closed());
        drop(pane);
        cx.update(|_| {});
        cx.run_until_parked();
        assert!(sender.is_closed());
    }

    #[gpui::test]
    fn refresh_keeps_known_data_until_the_revision_changes(cx: &mut TestAppContext) {
        let pane = cx.new(|_| Pane::default());
        pane.update(cx, |pane, cx| pane.value.load(cx, value, async { Ok(1) }));
        cx.run_until_parked();
        pane.update(cx, |pane, cx| {
            pane.value
                .refresh_if(cx, value, async { Ok(0) }, |&revision| revision != 0);
            assert_eq!(pane.value.data(), Some(&1));
        });
        cx.run_until_parked();
        pane.update(cx, |pane, cx| {
            assert_eq!(pane.value.data(), Some(&1));
            pane.value
                .refresh_then(cx, value, async { Err("offline".into()) }, |_, _| {
                    panic!("unsaved revision")
                });
        });
        cx.run_until_parked();
        pane.update(cx, |pane, cx| {
            assert_eq!(pane.value.data(), Some(&1));
            assert_eq!(pane.value.error(), Some("offline"));
            assert_eq!(pane.value.revision(), 1);
            pane.value.clear();
            assert!(pane.value.data().is_none() && pane.value.error().is_none());
            pane.value.load(cx, value, async { Ok(2) });
        });
        cx.run_until_parked();
        pane.read_with(cx, |pane, _| assert_eq!(pane.value.revision(), 2));
    }
}
