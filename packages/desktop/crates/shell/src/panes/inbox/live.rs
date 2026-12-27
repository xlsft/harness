use std::time::Duration;

use gpui::{Context, Task, Timer};
use harness_locales::tt;
use harness_wire::harness::agent::v1::{
    InboxChange, InboxCount, WatchInboxRequest, watch_inbox_response::Event,
};

use super::Inbox;

const RECONNECT_DELAY: Duration = Duration::from_secs(2);
// A pending page cannot retain more changes than the sidecar's own watcher buffer.
const MAX_PENDING_CHANGES: usize = 256;

#[derive(Default)]
pub(super) struct Live {
    task: Option<Task<()>>,
    pub(super) error: Option<String>,
    pub(super) pending: Vec<(InboxChange, Vec<InboxCount>)>,
}

impl Inbox {
    fn observe(&mut self, event: Event, counts: Vec<InboxCount>, cx: &mut Context<Self>) {
        match event {
            Event::Change(change) => {
                // A list response may describe a snapshot older than this event.
                if self.read.loading() {
                    if self.live.pending.len() == MAX_PENDING_CHANGES {
                        self.refresh(cx);
                    } else {
                        self.live.pending.push(((*change).clone(), counts.clone()));
                    }
                }
                self.pages.apply(*change, counts);
                self.resize();
                if self.list.item_count() == 0 && self.read.error().is_none() {
                    self.load_more(cx);
                }
            }
            Event::Resync(_) => self.refresh(cx),
            Event::CaughtUp(_) => self.live.error = None,
            Event::Heartbeat(_) => return,
        }
        cx.notify();
    }

    pub(super) fn watch(&mut self, cx: &mut Context<Self>) {
        if self.live.task.is_some() {
            return;
        }
        let service = self.ctx.service.clone();
        self.live.task = Some(cx.spawn(async move |view, cx| {
            let result: Result<(), String> = async {
                let mut stream = service.watch_inbox(WatchInboxRequest {}).await?;
                while let Some(response) = stream.next().await? {
                    let Some(event) = response.event else {
                        continue;
                    };
                    if view
                        .update(cx, |this, cx| this.observe(event, response.counts, cx))
                        .is_err()
                    {
                        break;
                    }
                }
                Ok(())
            }
            .await;
            if view
                .update(cx, |this, cx| {
                    this.live.error = Some(
                        result
                            .err()
                            .unwrap_or_else(|| tt("connection.error.closed").into()),
                    );
                    cx.notify();
                })
                .is_err()
            {
                return;
            }
            Timer::after(RECONNECT_DELAY).await;
            let _ = view.update(cx, |this, cx| {
                this.live.task = None;
                this.refresh(cx);
                this.watch(cx);
            });
        }));
    }
}
