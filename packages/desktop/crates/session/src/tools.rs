use std::collections::HashMap;

use harness_wire::harness::{
    agent::v1::{
        SessionEvent, SubagentInfo, ToolCallFinished, ToolCallStarted, ToolTitle,
        session_event::Event,
    },
    llm::v1::{ToolUseBlock, content_block::Block},
};

/// Borrowed evidence for one tool call in a single session log.
#[derive(Clone, Copy, Debug, Default)]
pub struct ToolCall<'a> {
    /// The assistant's invocation, if present in this transcript.
    pub reference: Option<&'a ToolUseBlock>,
    /// The actual invocation as started by the agent.
    pub started: Option<&'a ToolCallStarted>,
    /// The latest title, which may arrive before the invocation.
    pub title: Option<&'a ToolTitle>,
    /// Latest agent state associated with this invocation, including updates after completion.
    pub subagent: Option<&'a SubagentInfo>,
    /// The terminal event, including any background task reference.
    pub finished: Option<&'a ToolCallFinished>,
}

#[derive(Default)]
struct Positions {
    reference: Option<(usize, usize)>,
    started: Option<usize>,
    title: Option<usize>,
    subagent: Option<usize>,
    finished: Option<usize>,
}

impl Positions {
    fn resolve<'a>(&self, events: &'a [SessionEvent]) -> ToolCall<'a> {
        let event = |index: usize| events[index].event.as_ref();
        ToolCall {
            reference: self.reference.and_then(|(index, block)| {
                let Event::AssistantMessage(message) = event(index)? else {
                    return None;
                };
                match message.content[block].block.as_ref()? {
                    Block::ToolUse(tool) => Some(tool),
                    _ => None,
                }
            }),
            started: match self.started.and_then(event) {
                Some(Event::ToolCallStarted(started)) => Some(started),
                _ => None,
            },
            title: match self.title.and_then(event) {
                Some(Event::ToolTitle(title)) => Some(title),
                _ => None,
            },
            subagent: match self.subagent.and_then(event) {
                Some(Event::SubagentUpdated(update)) => update.agent.as_ref(),
                _ => None,
            },
            finished: match self.finished.and_then(event) {
                Some(Event::ToolCallFinished(finished)) => Some(finished),
                _ => None,
            },
        }
    }
}

#[derive(Default)]
pub(super) struct Tools {
    by_id: HashMap<String, usize>,
    order: Vec<Positions>,
    early: HashMap<String, Positions>,
}

impl Tools {
    fn positions(&mut self, id: &str) -> &mut Positions {
        let index = *self.by_id.entry(id.to_owned()).or_insert_with(|| {
            self.order.push(self.early.remove(id).unwrap_or_default());
            self.order.len() - 1
        });
        &mut self.order[index]
    }

    // Metadata may precede the invocation. It must not insert a transcript row.
    fn metadata(&mut self, id: &str) -> &mut Positions {
        match self.by_id.get(id) {
            Some(&index) => &mut self.order[index],
            None => self.early.entry(id.to_owned()).or_default(),
        }
    }

    pub(super) fn record(&mut self, event: &Event, index: usize) {
        match event {
            Event::AssistantMessage(message) => {
                for (block, content) in message.content.iter().enumerate() {
                    if let Some(Block::ToolUse(tool)) = &content.block {
                        self.positions(&tool.id).reference = Some((index, block));
                    }
                }
            }
            Event::ToolCallStarted(started) => {
                self.positions(&started.tool_use_id).started = Some(index);
            }
            Event::ToolTitle(title) if !title.title.is_empty() => {
                self.metadata(&title.tool_use_id).title = Some(index);
            }
            Event::SubagentUpdated(update) => {
                if let Some(agent) = &update.agent
                    && !agent.tool_use_id.is_empty()
                {
                    self.metadata(&agent.tool_use_id).subagent = Some(index);
                }
            }
            Event::ToolCallFinished(finished) => {
                self.positions(&finished.tool_use_id).finished = Some(index);
            }
            _ => {}
        }
    }

    pub(super) fn get<'a>(&self, id: &str, events: &'a [SessionEvent]) -> Option<ToolCall<'a>> {
        Some(self.order[*self.by_id.get(id)?].resolve(events))
    }

    pub(super) fn iter<'a>(
        &'a self,
        events: &'a [SessionEvent],
    ) -> impl Iterator<Item = ToolCall<'a>> {
        self.order.iter().map(|call| call.resolve(events))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Session;
    use harness_wire::harness::agent::v1::{SubagentState, SubagentUpdated};

    #[test]
    fn agent_updates_attach_to_one_call_even_before_start_and_after_finish() {
        let mut session = Session::new("s");
        let event = |seq, event| SessionEvent {
            session_id: "s".into(),
            seq,
            event: Some(event),
            ..Default::default()
        };
        let update = |state: SubagentState| {
            Event::SubagentUpdated(SubagentUpdated {
                agent: Some(SubagentInfo {
                    id: "worker".into(),
                    tool_use_id: "call".into(),
                    state: state.into(),
                    ..Default::default()
                }),
            })
        };
        session.record(event(1, update(SubagentState::Queued)));
        assert!(session.tool("call").is_none());
        session.record(event(
            2,
            Event::ToolCallStarted(ToolCallStarted {
                tool_use_id: "call".into(),
                name: "Agent".into(),
                ..Default::default()
            }),
        ));
        assert_eq!(
            session.tool("call").unwrap().subagent.unwrap().state(),
            SubagentState::Queued
        );
        session.record(event(
            3,
            Event::ToolCallFinished(ToolCallFinished {
                tool_use_id: "call".into(),
                ..Default::default()
            }),
        ));
        session.record(event(4, update(SubagentState::Finished)));
        assert_eq!(session.tools().count(), 1);
        let call = session.tool("call").unwrap();
        assert_eq!(call.subagent.unwrap().state(), SubagentState::Finished);
        assert!(call.finished.is_some());
    }
}
