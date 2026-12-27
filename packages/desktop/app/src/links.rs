//! Receive platform URLs before launch and defer navigation until the signed-in shell is ready.

use std::path::Path;

use async_channel::{Receiver, Sender};
use gpui::{App, Application, WindowHandle};
use harness_links::{DeepLink, Links};
use harness_shell::Shell;

const URL_BATCH_CAPACITY: usize = 16;

enum Event {
    Urls(Vec<String>),
    Ready,
}

/// Pending platform callbacks for the main window.
pub(super) struct Listener {
    sender: Sender<Event>,
    events: Receiver<Event>,
}

/// Register before GPUI starts so the URL that launched the app is retained.
pub(super) fn listen(application: &Application) -> Listener {
    let (sender, events) = async_channel::bounded(URL_BATCH_CAPACITY);
    let incoming = sender.clone();
    application.on_open_urls(move |urls| {
        // OS callbacks cannot wait for queue space. Retain the oldest batches on overflow.
        let _ = incoming.try_send(Event::Urls(urls));
    });
    Listener { sender, events }
}

impl Listener {
    /// Bind startup and subsequent requests to the main window without keeping it alive.
    pub(super) fn attach(self, window: WindowHandle<Shell>, cx: &mut App) {
        let Ok(shell) = window.entity(cx) else {
            return;
        };
        let Self { sender, events } = self;
        let mut ready = shell.read(cx).can_navigate();
        cx.observe(&shell, move |shell, cx| {
            let next = shell.read(cx).can_navigate();
            if next && !ready {
                // Every pending batch also rechecks readiness, including when this queue is full.
                let _ = sender.try_send(Event::Ready);
            }
            ready = next;
        })
        .detach();

        cx.spawn(async move |cx| {
            let mut links = Links::default();
            while let Ok(event) = events.recv().await {
                let mut focus = false;
                if let Event::Urls(urls) = event {
                    // Validate folders off the UI thread, one batch at a time to preserve order.
                    (links, focus) = cx
                        .background_executor()
                        .spawn(async move {
                            let delivery = links.receive(urls, Path::is_dir);
                            (links, delivery.focus)
                        })
                        .await;
                }
                if window
                    .update(cx, |shell, window, cx| {
                        if focus {
                            cx.activate(true);
                            window.activate_window();
                        }
                        if let Some(link) = take_navigation(&links, shell.can_navigate()) {
                            shell.open_link(link, window, cx);
                        }
                    })
                    .is_err()
                {
                    break;
                }
            }
        })
        .detach();
    }
}

fn take_navigation(links: &Links, ready: bool) -> Option<DeepLink> {
    // As in the web client, the last request in a startup batch chooses the destination.
    ready.then(|| links.take().pop()).flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pending_navigation_survives_login_and_focus_without_sending_a_prompt() {
        let links = Links::default();
        assert!(
            links
                .receive(["harness://new?prompt=first"], |_| false)
                .queued
        );
        assert_eq!(take_navigation(&links, false), None);
        let batch = links.receive(
            [
                "harness://session/abc?prompt=inspect+this",
                "harness://new?prompt=unsafe&autosend=true",
                "harness://focus",
            ],
            |_| false,
        );
        assert!(batch.focus && batch.queued);
        assert_eq!(take_navigation(&links, false), None);
        assert_eq!(
            take_navigation(&links, true),
            Some(DeepLink::Session {
                id: "abc".into(),
                prompt: "inspect this".into(),
            })
        );
        assert_eq!(take_navigation(&links, true), None);
    }
}
