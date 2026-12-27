use crate::Transcript;
use gpui::{App, Context, Div, EventEmitter, prelude::*};
use harness_locales::tt;
use harness_session::Session;
use harness_ui::icon_button;
use harness_wire::harness::{
    agent::v1::{SessionEvent, session_event::Event},
    llm::v1::content_block::Block,
};

pub(super) type Hint = fn(&str, &App) -> Option<&'static str>;

/// Request playback of one finished turn, or stop playback if it is already active.
#[derive(Clone, Debug, PartialEq)]
pub struct ReadAloud {
    /// Stable playback key within this session.
    pub id: String,
    /// Original answer Markdown. Narration is prepared by the playback owner.
    pub text: String,
}

/// Playback state supplied by the session window.
#[derive(Clone, Debug, PartialEq)]
pub struct Speech {
    /// The active answer key.
    pub id: String,
    /// True while the provider prepares the audio.
    pub loading: bool,
}

impl EventEmitter<ReadAloud> for Transcript {}

/// Deliver the same answer as the read button, even when a newer prompt is already queued.
pub fn last_answer(session: &Session) -> Option<ReadAloud> {
    let events = session.events();
    let end = events
        .iter()
        .rposition(|frame| matches!(frame.event, Some(Event::TurnFinished(_))))?;
    answer(events, end).map(|(_, answer)| answer)
}

pub(super) fn answer(events: &[SessionEvent], end: usize) -> Option<(usize, ReadAloud)> {
    let before = events.get(..end)?;
    let start = before
        .iter()
        .rposition(|frame| {
            matches!(
                frame.event,
                Some(Event::UserMessage(_) | Event::TurnFinished(_) | Event::Rewound(_))
            )
        })
        .map_or(0, |index| index + 1);
    let mut latest = None;
    let mut blocks = Vec::new();
    for (index, frame) in before.iter().enumerate().skip(start) {
        let Some(Event::AssistantMessage(message)) = &frame.event else {
            continue;
        };
        for part in &message.content {
            if let Some(Block::Text(text)) = &part.block
                && text.object.is_none()
                && !text.text.trim().is_empty()
            {
                latest = Some((index, &message.message_id));
                blocks.push(text.text.as_str());
            }
        }
    }
    let (index, id) = latest?;
    Some((
        index,
        ReadAloud {
            id: if id.is_empty() {
                format!("event-{index}")
            } else {
                id.clone()
            },
            text: blocks.join("\n\n"),
        },
    ))
}

impl Transcript {
    /// Enable manual playback with the window's current provider availability check.
    pub fn with_read_hint(mut self, hint: Hint) -> Self {
        self.read_hint = Some(hint);
        self
    }

    /// Reflect provider loading and playback without changing transcript scroll position.
    pub fn set_speech(&mut self, state: Option<Speech>, cx: &mut Context<Self>) {
        if self.speech != state {
            self.speech = state;
            cx.notify();
        }
    }

    pub(super) fn speech_button(
        &self,
        footer: Div,
        index: usize,
        session: &Session,
        cx: &Context<Self>,
    ) -> Div {
        let Some(hint) = self.read_hint else {
            return footer;
        };
        let Some(&end) = self.timeline.answers.get(&index) else {
            return footer;
        };
        let Some((answer, disabled)) = self.cache.playback.get(end, || {
            let (_, answer) = answer(session.events(), end)?;
            let reason = hint(&answer.text, cx);
            Some((std::sync::Arc::new(answer), reason))
        }) else {
            return footer;
        };
        let active = self.speech.as_ref().filter(|state| state.id == answer.id);
        let reason = if active.is_some() { None } else { disabled };
        let (glyph, label) = match active {
            Some(state) => (
                if state.loading { "loading" } else { "stop" },
                tt("transcript.speech.stop"),
            ),
            None => ("speaker", tt("transcript.speech.read")),
        };
        let Some(session) = self.session.as_ref().map(std::sync::Arc::downgrade) else {
            return footer;
        };
        let log = self.log_id.clone();
        footer.child(
            icon_button("read-aloud", glyph, reason.unwrap_or(label))
                .size(14.)
                .hit_size(26.)
                .selected(active.is_some())
                .disabled(reason.is_some())
                .on_click(cx.listener(move |this, _, _, cx| {
                    if this.log_id == log
                        && this.timeline.answers.get(&index) == Some(&end)
                        && this.session.as_ref().is_some_and(|current| {
                            session.ptr_eq(&std::sync::Arc::downgrade(current))
                        })
                    {
                        cx.emit((*answer).clone());
                    }
                })),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::{
        agent::v1::AssistantMessage,
        llm::v1::{ContentBlock, TextBlock},
    };
    #[test]
    fn narration_only_includes_authored_text_from_the_finished_turn() {
        let frame = |event| SessionEvent {
            event: Some(event),
            ..Default::default()
        };
        let say = |text: &str| {
            frame(Event::AssistantMessage(AssistantMessage {
                message_id: text.into(),
                content: vec![
                    ContentBlock {
                        block: Some(Block::Thinking(Default::default())),
                    },
                    ContentBlock {
                        block: Some(Block::Text(TextBlock {
                            text: text.into(),
                            ..Default::default()
                        })),
                    },
                ],
                ..Default::default()
            }))
        };
        let events = [
            say("old"),
            frame(Event::UserMessage(Default::default())),
            say("first"),
            say("last"),
            frame(Event::TurnFinished(Default::default())),
            say("future"),
        ];
        assert_eq!(
            answer(&events, 4),
            Some((
                3,
                ReadAloud {
                    id: "last".into(),
                    text: "first\n\nlast".into()
                }
            ))
        );
        assert!(answer(&events, 2).is_none());
    }
}
