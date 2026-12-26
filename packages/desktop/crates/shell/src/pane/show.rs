//! Apply each requested pane at most once, including across session switches.
use super::{Pane, Shell};
use gpui::{Context, Window};
use harness_wire::harness::agent::v1::{
    SessionEvent, ShowRequested, session_event::Event, show_requested::Kind,
};
use std::collections::VecDeque;

const SHOWN_LIMIT: usize = 200;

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

    pub(super) fn take<'a>(
        &mut self,
        log: &str,
        events: &'a [SessionEvent],
    ) -> Option<&'a ShowRequested> {
        if self.log != log || self.cursor > events.len() {
            log.clone_into(&mut self.log);
            self.switch();
        }
        let pending = &events[self.cursor..];
        self.cursor = events.len();
        // The newest request wins. A new user message ends the previous request's lifetime.
        for frame in pending.iter().rev() {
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
                    if self.seen.len() >= SHOWN_LIMIT {
                        self.seen.pop_front();
                    }
                    self.seen.push_back(key);
                    return Some(request);
                }
                _ => {}
            }
        }
        None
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
        let Some(request) = self.active.as_ref().and_then(|session| {
            let session = session.read().ok()?;
            if session.info()?.remote || session.ended() || !session.caught_up() {
                return None;
            }
            self.panes
                .requests
                .take(session.log_id(), session.events())
                .cloned()
        }) else {
            return;
        };
        match request.kind() {
            Kind::File => self.open_target(Pane::Files, &file_target(&request), window, cx),
            Kind::Diff => self.open_target(Pane::Changes, &request.path, window, cx),
            // PreviewStart already opened the page on the host. Replaying the URL would
            // create a second tab and could repeat a navigation after reconnecting.
            Kind::Url if self.pane_available(Pane::Browser) => {
                self.open_pane(Pane::Browser, window, cx);
            }
            Kind::Terminal if self.pane_available(Pane::Terminal) => {
                self.open_pane(Pane::Terminal, window, cx);
                if let Some(view) = self.panes.views.get(&Pane::Terminal) {
                    crate::panes::reveal_terminal(view, request.terminal_id, window, cx);
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
