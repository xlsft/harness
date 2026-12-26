//! Apply each requested pane at most once, including across session switches.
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
                    if request.kind() != Kind::Terminal {
                        return None;
                    }
                    if request.terminal_id.is_empty() {
                        continue;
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
