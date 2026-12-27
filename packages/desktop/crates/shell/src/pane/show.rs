//! Apply each requested pane at most once, including across session switches.
use super::{Pane, Shell};
use gpui::{Context, Window};
use harness_wire::harness::agent::v1::{
    SessionEvent, ShowRequested, session_event::Event, show_requested::Kind,
};
use std::collections::VecDeque;

const SHOWN_LIMIT: usize = 200;

struct Receipt {
    key: (String, String),
    end: usize,
}

#[derive(Default)]
pub(super) struct Requests {
    log: String,
    cursor: usize,
    seen: VecDeque<(String, String)>,
}

impl Requests {
    pub(super) fn switch(&mut self) {
        self.cursor = 0;
    }

    fn pending(&mut self, log: &str, events: &[SessionEvent]) -> Option<(ShowRequested, Receipt)> {
        if self.log != log || self.cursor > events.len() {
            log.clone_into(&mut self.log);
            self.switch();
        }
        let start = self.cursor;
        self.cursor = events.len();
        // The newest request wins. A new user message ends the previous request's lifetime.
        for (offset, frame) in events[start..].iter().enumerate().rev() {
            match frame.event.as_ref() {
                Some(Event::UserMessage(_)) => return None,
                Some(Event::ShowRequested(request)) => {
                    match request.kind() {
                        Kind::Terminal if request.terminal_id.is_empty() => continue,
                        Kind::File if request.path.is_empty() => continue,
                        Kind::Url if !harness_links::browser_address(&request.url) => return None,
                        Kind::File | Kind::Diff | Kind::Terminal | Kind::Url => {}
                        Kind::Unspecified => return None,
                    }
                    let id = if request.tool_use_id.is_empty() {
                        format!("show{log}:{}", frame.seq)
                    } else {
                        request.tool_use_id.clone()
                    };
                    let key = (frame.session_id.clone(), id);
                    if self.seen.contains(&key) {
                        return None;
                    }
                    // Retry this event on the next sync if the destination cannot mount yet.
                    self.cursor = start + offset;
                    return Some((
                        request.clone(),
                        Receipt {
                            key,
                            end: events.len(),
                        },
                    ));
                }
                _ => {}
            }
        }
        None
    }

    fn acknowledge(&mut self, receipt: Receipt) {
        self.cursor = receipt.end;
        if self.seen.len() >= SHOWN_LIMIT {
            self.seen.pop_front();
        }
        self.seen.push_back(receipt.key);
    }
}

fn file_target(request: &ShowRequested) -> String {
    if request.line_start <= 0 {
        return request.path.clone();
    }
    format!(
        "{}#L{}-L{}",
        request.path,
        request.line_start,
        request.line_end.max(request.line_start)
    )
}

impl Shell {
    pub(super) fn show_requested(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some((request, receipt)) = self.active.as_ref().and_then(|session| {
            let session = session.read().ok()?;
            if session.info()?.remote || session.ended() || !session.caught_up() {
                return None;
            }
            self.panes
                .requests
                .pending(session.log_id(), session.events())
        }) else {
            return;
        };
        let (pane, target) = match request.kind() {
            Kind::File => (Pane::Files, Some(file_target(&request))),
            Kind::Diff => (Pane::Changes, Some(request.path)),
            // PreviewStart already opened the page on the host. Replaying the URL would
            // create a second tab and could repeat a navigation after reconnecting.
            Kind::Url => (Pane::Browser, None),
            Kind::Terminal => (Pane::Terminal, None),
            Kind::Unspecified => return,
        };
        if !self.pane_available(pane) {
            return;
        }
        if let Some(target) = target {
            self.open_target(pane, &target, window, cx);
        } else {
            self.open_pane(pane, window, cx);
        }
        let Some(view) = self.panes.views.get(&pane) else {
            return;
        };
        if pane == Pane::Terminal {
            crate::panes::reveal_terminal(view, request.terminal_id, window, cx);
        }
        self.panes.requests.acknowledge(receipt);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    impl Requests {
        fn take(&mut self, log: &str, events: &[SessionEvent]) -> Option<ShowRequested> {
            let (request, receipt) = self.pending(log, events)?;
            self.acknowledge(receipt);
            Some(request)
        }
    }

    fn request(seq: i64, id: &str) -> SessionEvent {
        SessionEvent {
            seq,
            session_id: "chat".into(),
            event: Some(Event::ShowRequested(ShowRequested {
                tool_use_id: id.into(),
                terminal_id: "tab".into(),
                kind: Kind::Terminal as i32,
                ..Default::default()
            })),
            ..Default::default()
        }
    }

    #[test]
    fn a_blocked_destination_retries_without_a_new_event_until_acknowledged() {
        let mut shows = Requests::default();
        let events = [request(1, "first"), request(2, "last")];
        assert_eq!(shows.pending("log", &events).unwrap().0.tool_use_id, "last");
        assert_eq!(shows.take("log", &events).unwrap().tool_use_id, "last");
        assert!(shows.pending("log", &events).is_none());
        shows.switch();
        assert!(shows.pending("log", &events).is_none());
    }

    #[test]
    fn a_later_request_or_turn_supersedes_a_blocked_destination() {
        let mut shows = Requests::default();
        let mut events = vec![request(1, "first")];
        assert!(shows.pending("log", &events).is_some());
        events.push(request(2, "newer"));
        assert_eq!(
            shows.pending("log", &events).unwrap().0.tool_use_id,
            "newer"
        );
        events.push(SessionEvent {
            seq: 3,
            event: Some(Event::UserMessage(Default::default())),
            ..Default::default()
        });
        assert!(shows.pending("log", &events).is_none());
        assert!(shows.pending("log", &events).is_none());
    }

    #[test]
    fn preview_reveals_the_session_browser_once_only_for_web_targets() {
        let mut shows = Requests::default();
        let preview = |seq, url: &str| SessionEvent {
            seq,
            session_id: "chat".into(),
            event: Some(Event::ShowRequested(ShowRequested {
                kind: Kind::Url.into(),
                url: url.into(),
                ..Default::default()
            })),
            ..Default::default()
        };
        let mut events = vec![preview(1, "file:///tmp/preview")];
        assert!(shows.take("log", &events).is_none());
        events.push(preview(2, "http://localhost:3000"));
        assert_eq!(shows.take("log", &events).unwrap().kind(), Kind::Url);
        shows.switch();
        assert!(shows.take("log", &events).is_none());
    }

    #[test]
    fn file_ranges_and_diff_roots_share_the_one_shot_cursor() {
        let mut file = ShowRequested {
            kind: Kind::File.into(),
            path: "/repo/src/doc.md".into(),
            line_start: 9,
            ..Default::default()
        };
        assert_eq!(file_target(&file), "/repo/src/doc.md#L9-L9");
        file.line_end = 12;
        assert_eq!(file_target(&file), "/repo/src/doc.md#L9-L12");
        let mut events = vec![SessionEvent {
            seq: 1,
            event: Some(Event::ShowRequested(file)),
            ..Default::default()
        }];
        let mut shows = Requests::default();
        assert_eq!(shows.take("session", &events).unwrap().kind(), Kind::File);
        events.push(SessionEvent {
            seq: 2,
            event: Some(Event::ShowRequested(ShowRequested {
                kind: Kind::Diff.into(),
                ..Default::default()
            })),
            ..Default::default()
        });
        assert_eq!(shows.take("session", &events).unwrap().kind(), Kind::Diff);
        assert!(shows.take("session", &events).is_none());
    }

    #[test]
    fn latest_request_wins_once_and_new_turn_invalidates_background_requests() {
        let mut shows = Requests::default();
        let mut events = vec![request(1, "first"), request(2, "last")];
        assert_eq!(shows.take("log", &events).unwrap().tool_use_id, "last");
        assert!(shows.take("log", &events).is_none());
        shows.switch();
        assert!(shows.take("log", &events).is_none());
        events.push(request(3, "pending"));
        events.push(SessionEvent {
            seq: 4,
            event: Some(Event::UserMessage(Default::default())),
            ..Default::default()
        });
        assert!(shows.take("log", &events).is_none());
    }

    #[test]
    fn fallback_sequence_is_scoped_to_the_session_log() {
        let mut shows = Requests::default();
        let mut events = vec![request(1, "")];
        assert!(shows.take("log", &events).is_some());
        assert!(shows.take("replacement", &events).is_some());
        shows.switch();
        assert!(shows.take("replacement", &events).is_none());
        events[0].session_id = "other".into();
        shows.switch();
        assert!(shows.take("replacement", &events).is_some());
    }
}
