use std::collections::HashMap;

use harness_wire::harness::{
    agent::v1::{SessionEvent, ToolCallFinished, ToolCallStarted, ToolTitle, session_event::Event},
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
    /// The terminal event, including any background task reference.
    pub finished: Option<&'a ToolCallFinished>,
}

#[derive(Default)]
struct Positions {
    reference: Option<(usize, usize)>,
    started: Option<usize>,
    title: Option<usize>,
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
    early_titles: HashMap<String, usize>,
}

impl Tools {
    fn positions(&mut self, id: &str) -> &mut Positions {
        let index = *self.by_id.entry(id.to_owned()).or_insert_with(|| {
            self.order.push(Positions {
                title: self.early_titles.remove(id),
                ..Positions::default()
            });
            self.order.len() - 1
        });
        &mut self.order[index]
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
                if let Some(&position) = self.by_id.get(&title.tool_use_id) {
                    self.order[position].title = Some(index);
                } else {
                    self.early_titles.insert(title.tool_use_id.clone(), index);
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
