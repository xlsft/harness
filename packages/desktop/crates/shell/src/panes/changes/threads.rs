//! Incremental transcript projection. Never treat thinking or tool JSON as a reply.
use harness_session::Session;
use harness_ui::{DiffAnchor, DiffSide};
use harness_wire::harness::{
    agent::v1::{assistant_delta::Delta, session_event::Event},
    llm::v1::{ContentBlock, content_block::Block},
};
use harness_workspace::review::parse;
use std::collections::HashSet;

#[derive(Default)]
pub(super) struct Threads {
    log: String,
    cursor: usize,
    active: Option<usize>,
    entries: Vec<Entry>,
    queued: Vec<Entry>,
    accepted: HashSet<String>,
}

pub(super) struct Entry {
    pub label: String,
    pub anchor: DiffAnchor,
    pub text: String,
    pub reply: String,
    message: String,
    pub streaming: bool,
    pub queued: bool,
}

fn visible(content: &[ContentBlock]) -> impl Iterator<Item = &str> {
    content
        .iter()
        .filter_map(|block| match block.block.as_ref()? {
            Block::Text(text) => Some(text.text.as_str()),
            _ => None,
        })
}

fn comments(content: &[ContentBlock], queued: bool) -> impl Iterator<Item = Entry> + '_ {
    visible(content).flat_map(parse).map(move |item| Entry {
        label: item.path.into(),
        anchor: DiffAnchor {
            side: if item.sign == '-' {
                DiffSide::Old
            } else {
                DiffSide::New
            },
            line: item.line,
            sign: item.sign,
            code: item.code.to_owned().into(),
            hunk: 0,
        },
        text: item.text.into(),
        reply: String::new(),
        message: String::new(),
        streaming: !queued,
        queued,
    })
}

impl Threads {
    pub fn entries(&self) -> impl Iterator<Item = &Entry> {
        self.entries.iter().chain(&self.queued)
    }

    pub fn accepted(&self, uuid: &str) -> bool {
        self.accepted.contains(uuid)
    }

    pub fn sync(&mut self, session: &Session) {
        if self.log != session.log_id() || self.cursor > session.events().len() {
            *self = Self {
                log: session.log_id().to_string(),
                ..Default::default()
            };
        }
        for event in &session.events()[self.cursor..] {
            if let Some(event) = &event.event {
                self.push(event);
            }
        }
        self.cursor = session.events().len();
        self.queued.clear();
        for message in session.queued() {
            if !self.accepted.contains(&message.uuid) {
                self.queued.extend(comments(&message.content, true));
            }
        }
    }

    fn push(&mut self, event: &Event) {
        if let Event::UserMessage(user) = event {
            self.active = None;
            for entry in comments(&user.content, false) {
                self.active.get_or_insert(self.entries.len());
                self.entries.push(entry);
            }
            if self.active.is_some() {
                self.accepted.extend(user.client_uuids.iter().cloned());
            }
            return;
        }
        let Some(active) = self.active else { return };
        match event {
            Event::AssistantDelta(delta) => {
                let Some(Delta::Text(text)) = &delta.delta else {
                    return;
                };
                for entry in &mut self.entries[active..] {
                    if entry.message != delta.message_id {
                        entry.message.clone_from(&delta.message_id);
                        entry.reply.clear();
                    }
                    entry.reply.push_str(text);
                    entry.streaming = true;
                }
            }
            Event::AssistantMessage(message) => {
                let answer = visible(&message.content).collect::<Vec<_>>().join("\n");
                if !answer.trim().is_empty() {
                    for entry in &mut self.entries[active..] {
                        entry.reply.clone_from(&answer);
                        entry.streaming = false;
                    }
                }
            }
            Event::TurnFinished(_) => {
                for entry in &mut self.entries[active..] {
                    entry.streaming = false;
                }
                self.active = None;
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::attachments::Attachments;
    use harness_wire::harness::agent::v1::{AssistantDelta, AssistantMessage, UserMessage};
    #[test]
    fn reply_follows_visible_output_until_the_next_user_message() {
        let mut log = Threads::default();
        let content = |text: &str| Attachments::default().content(text.into());
        log.push(&Event::UserMessage(UserMessage {
            content: content(
                "Review comment on your changes:\n\nsrc/lib.rs:2\n```diff\n-old\n```\nWhy?",
            ),
            ..Default::default()
        }));
        for delta in [Delta::Thinking("hidden".into()), Delta::Text("ok".into())] {
            log.push(&Event::AssistantDelta(AssistantDelta {
                delta: Some(delta),
                ..Default::default()
            }));
        }
        assert_eq!(log.entries[0].anchor.side, DiffSide::Old);
        assert_eq!(log.entries[0].reply, "ok");
        let answer = |text: &str| {
            Event::AssistantMessage(AssistantMessage {
                content: content(text),
                ..Default::default()
            })
        };
        log.push(&answer("final"));
        log.push(&Event::UserMessage(Default::default()));
        log.push(&answer("later"));
        assert_eq!(log.entries[0].reply, "final");
        assert!(!log.entries[0].streaming);
    }
}
