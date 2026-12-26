//! Device-local opt-in for reading new answers in the selected transcript.

use std::io;

use crate::{Shell, playback};
use gpui::{App, Context, Global};
use harness_locales::tt;
use harness_session::Session;
use harness_transcript::{ReadAloud, Speech, last_answer};
use harness_wire::harness::agent::v1::{
    rewind_request::Mode, session_event::Event, turn_finished::Result,
};

/// A profile preference shared by speech settings and the active transcript.
pub struct AutoRead {
    enabled: bool,
    write: fn(bool) -> io::Result<()>,
}

impl Global for AutoRead {}

impl AutoRead {
    /// Register the native profile adapter once at application startup.
    pub fn install(enabled: bool, write: fn(bool) -> io::Result<()>, cx: &mut App) {
        cx.set_global(Self { enabled, write });
    }
}

pub(crate) fn automatic(cx: &App) -> bool {
    cx.try_global::<AutoRead>().is_some_and(|pref| pref.enabled)
}

pub(crate) fn set_automatic(enabled: bool, cx: &mut App) -> io::Result<()> {
    if enabled == automatic(cx) {
        return Ok(());
    }
    let write = cx
        .try_global::<AutoRead>()
        .ok_or(io::ErrorKind::Unsupported)?
        .write;
    write(enabled)?;
    AutoRead::install(enabled, write, cx);
    Ok(())
}

/// Only consume the newly appended tail. History and reconnect snapshots establish
/// the baseline, and a disabled preference never leaves answers queued for later.
#[derive(Default)]
pub(super) struct Reader {
    log: String,
    seen: usize,
    previous_turn: bool,
}

impl Reader {
    fn advance(&mut self, session: &Session) -> bool {
        if !session.caught_up() {
            *self = Self::default();
            return false;
        }
        let events = session.events();
        if self.log != session.log_id() || self.seen > events.len() {
            self.log = session.log_id().to_owned();
            self.seen = 0;
            self.previous_turn = false;
        }
        let start = std::mem::replace(&mut self.seen, events.len());
        for frame in events[start..].iter().rev() {
            match &frame.event {
                Some(Event::TurnFinished(turn)) => {
                    let had_turn = std::mem::replace(&mut self.previous_turn, true);
                    return had_turn && turn.result() == Result::Success;
                }
                Some(Event::Rewound(rewind))
                    if matches!(
                        rewind.mode(),
                        Mode::Conversation | Mode::CodeAndConversation
                    ) =>
                {
                    self.previous_turn = false;
                    return false;
                }
                _ => {}
            }
        }
        false
    }
}

pub(super) fn read_hint(markdown: &str, cx: &App) -> Option<&'static str> {
    if playback::speakable(markdown).is_empty() {
        Some(tt("speech.readAloud.empty"))
    } else if !playback::available(cx) {
        Some(tt("speech.readAloud.unavailable"))
    } else {
        None
    }
}

impl Shell {
    pub(super) fn stop_speech(&mut self, cx: &mut App) {
        self.reader = Reader::default();
        playback::stop(cx);
    }

    pub(super) fn sync_speech(&mut self, cx: &mut Context<Self>) {
        let state = playback::active(cx).map(|id| Speech {
            id: id.into(),
            loading: playback::loading(cx),
        });
        self.transcript
            .update(cx, |view, cx| view.set_speech(state, cx));
        if let Some(error) = playback::error(cx) {
            self.error = Some(error.to_owned());
            cx.notify();
        }
    }

    pub(super) fn read_answer(&self, answer: &ReadAloud, cx: &mut App) {
        playback::toggle(self.service(), &answer.id, &answer.text, cx);
    }

    pub(super) fn observe_answers(&mut self, session: &Session, cx: &mut App) {
        if (!session.caught_up() || self.reader.log != session.log_id())
            && playback::active(cx).is_some()
        {
            self.stop_speech(cx);
        }
        if self.reader.advance(session)
            && automatic(cx)
            && let Some(answer) = last_answer(session)
            && playback::active(cx) != Some(answer.id.as_str())
        {
            self.read_answer(&answer, cx);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    use harness_wire::harness::agent::v1::{
        SessionEvent, SessionInfo, SubscribeResponse, TurnFinished,
    };

    fn snapshot(session: &mut Session, log: &str) {
        session.apply(SubscribeResponse {
            log_id: log.into(),
            session: Some(SessionInfo {
                id: session.id().into(),
                ..Default::default()
            }),
            ..Default::default()
        });
    }

    fn finish(session: &mut Session, result: Result) {
        session.apply(SubscribeResponse {
            event: Some(SessionEvent {
                session_id: session.id().into(),
                seq: (session.events().len() + 1) as i64,
                event: Some(Event::TurnFinished(TurnFinished {
                    result: result as i32,
                    ..Default::default()
                })),
                ..Default::default()
            }),
            ..Default::default()
        });
    }

    #[test]
    fn only_a_new_success_after_an_existing_turn_can_play_once() {
        let mut reader = Reader::default();
        let mut session = Session::new("a");
        snapshot(&mut session, "one");
        assert!(!reader.advance(&session));
        finish(&mut session, Result::Success);
        assert!(!reader.advance(&session));
        finish(&mut session, Result::Interrupted);
        assert!(!reader.advance(&session));
        finish(&mut session, Result::Success);
        finish(&mut session, Result::ErrorMaxTurns);
        assert!(!reader.advance(&session));
        finish(&mut session, Result::Success);
        assert!(reader.advance(&session));
        assert!(!reader.advance(&session));
    }

    #[test]
    fn reconnect_and_replaced_logs_never_speak_replayed_answers() {
        let mut reader = Reader::default();
        let mut session = Session::new("a");
        snapshot(&mut session, "one");
        finish(&mut session, Result::Success);
        assert!(!reader.advance(&session));
        session.subscribe();
        finish(&mut session, Result::Success);
        assert!(!reader.advance(&session));
        snapshot(&mut session, "one");
        assert!(!reader.advance(&session));
        finish(&mut session, Result::Success);
        assert!(reader.advance(&session));
        snapshot(&mut session, "two");
        snapshot(&mut session, "two");
        for _ in 0..5 {
            finish(&mut session, Result::Success);
        }
        assert!(!reader.advance(&session));
    }

    #[gpui::test]
    fn opt_in_is_local_and_requires_successful_storage(cx: &mut gpui::TestAppContext) {
        cx.update(|cx| {
            assert!(!automatic(cx));
            AutoRead::install(false, |_| Err(io::ErrorKind::PermissionDenied.into()), cx);
            assert!(set_automatic(true, cx).is_err());
            assert!(!automatic(cx));
            AutoRead::install(false, |_| Ok(()), cx);
            set_automatic(true, cx).unwrap();
            assert!(automatic(cx));
            set_automatic(false, cx).unwrap();
            assert!(!automatic(cx));
        });
    }
}
