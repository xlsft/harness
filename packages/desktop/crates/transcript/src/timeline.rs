use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use crate::EventPresentation;
use harness_wire::harness::{
    agent::v1::{
        SessionEvent, assistant_delta::Delta, rewind_request::Mode, session_event::Event,
        turn_finished,
    },
    llm::v1::content_block::Block,
};
use harness_workspace::{Placement, Registry};

pub(super) enum Row {
    Event(usize),
    Streaming(BTreeMap<(i32, bool), String>),
    Tool(String),
    Presentation { module: usize, event: usize },
}

#[derive(Default)]
pub(super) struct Timeline {
    pub rows: Vec<Row>,
    pub seen: usize,
    tools: HashMap<String, usize>,
    hidden: HashSet<String>,
    inline: HashMap<usize, usize>,
    pinned: BTreeMap<usize, usize>,
    streaming: HashMap<String, usize>,
}

impl Timeline {
    /// Return changed positions so the list can keep unrelated measured heights.
    pub fn append(
        &mut self,
        events: &[SessionEvent],
        registry: &Registry,
        presenters: &[EventPresentation],
    ) -> BTreeSet<usize> {
        let mut dirty = BTreeSet::new();
        if self.seen == events.len() {
            return dirty;
        }
        let tail = self.rows.len() - self.pinned.len();
        dirty.extend(tail..self.rows.len());
        self.rows.truncate(tail);
        dirty.extend(self.inline.values().copied());
        for (index, frame) in events.iter().enumerate().skip(self.seen) {
            let Some(event) = frame.event.as_ref() else {
                continue;
            };
            match event {
                Event::AssistantDelta(delta) => {
                    let (thinking, text) = match &delta.delta {
                        Some(Delta::Text(text)) => (false, text),
                        Some(Delta::Thinking(text)) => (true, text),
                        _ => continue,
                    };
                    let row = *self
                        .streaming
                        .entry(delta.message_id.clone())
                        .or_insert_with(|| {
                            self.rows.push(Row::Streaming(BTreeMap::new()));
                            self.rows.len() - 1
                        });
                    if let Row::Streaming(blocks) = &mut self.rows[row] {
                        blocks
                            .entry((delta.index, thinking))
                            .or_default()
                            .push_str(text);
                    }
                    dirty.insert(row);
                }
                Event::AssistantMessage(message) => {
                    let visible = message.content.iter().any(|part| {
                        matches!(
                            part.block,
                            Some(
                                Block::Text(_)
                                    | Block::Thinking(_)
                                    | Block::Image(_)
                                    | Block::Document(_)
                            )
                        )
                    });
                    if let Some(row) = self.streaming.remove(&message.message_id) {
                        if visible {
                            self.rows[row] = Row::Event(index);
                            dirty.insert(row);
                        } else {
                            self.remove(row);
                            dirty.extend(row..self.rows.len());
                        }
                    } else if visible {
                        self.rows.push(Row::Event(index));
                    }
                    for part in &message.content {
                        if let Some(Block::ToolUse(tool)) = &part.block {
                            self.start(&tool.id, &tool.name, registry, &mut dirty);
                        }
                    }
                }
                Event::ToolCallStarted(tool) => {
                    self.start(&tool.tool_use_id, &tool.name, registry, &mut dirty);
                }
                Event::ToolCallFinished(tool) => {
                    if !self.hidden.contains(&tool.tool_use_id) {
                        dirty.insert(self.tool(&tool.tool_use_id));
                    }
                }
                Event::SubagentUpdated(update) => {
                    if let Some(agent) = &update.agent
                        && let Some(row) = self.tools.get(&agent.tool_use_id)
                    {
                        dirty.insert(*row);
                    }
                }
                Event::ToolTitle(title) => {
                    if let Some(row) = self.tools.get(&title.tool_use_id) {
                        dirty.insert(*row);
                    }
                }
                Event::Rewound(rewind) => {
                    if matches!(
                        rewind.mode(),
                        Mode::Conversation | Mode::CodeAndConversation
                    ) && let Some((start, event)) =
                        self.checkpoint(events, &rewind.checkpoint_id)
                    {
                        dirty.extend(start..self.rows.len());
                        self.rows.truncate(start);
                        self.pinned.retain(|_, index| *index < event);
                        self.tools.retain(|_, row| *row < start);
                        self.streaming.retain(|_, row| *row < start);
                        self.inline.retain(|_, row| *row < start);
                    }
                    self.rows.push(Row::Event(index));
                }
                Event::TurnFinished(turn)
                    if matches!(
                        turn.result(),
                        turn_finished::Result::ErrorDuringExecution
                            | turn_finished::Result::ErrorMaxTurns
                            | turn_finished::Result::Interrupted
                    ) =>
                {
                    self.rows.push(Row::Event(index))
                }
                Event::UserMessage(_)
                | Event::Notice(_)
                | Event::PermissionRequest(_)
                | Event::Question(_)
                | Event::PlanProposed(_) => self.rows.push(Row::Event(index)),
                _ => {
                    for (module, presenter) in presenters.iter().enumerate() {
                        let Some(placement) = (presenter.placement)(event) else {
                            continue;
                        };
                        self.pinned.remove(&module);
                        if let Some(row) = self.inline.remove(&module) {
                            self.remove(row);
                            dirty.extend(row..self.rows.len());
                        }
                        match placement {
                            Placement::Pinned => {
                                self.pinned.insert(module, index);
                            }
                            Placement::Inline => {
                                self.inline.insert(module, self.rows.len());
                                self.rows.push(Row::Presentation {
                                    module,
                                    event: index,
                                });
                            }
                            Placement::Remove => {}
                        }
                    }
                }
            }
        }
        self.rows.extend(
            self.pinned
                .iter()
                .map(|(&module, &event)| Row::Presentation { module, event }),
        );
        self.seen = events.len();
        dirty
    }

    fn checkpoint(&self, events: &[SessionEvent], id: &str) -> Option<(usize, usize)> {
        self.rows.iter().enumerate().find_map(|(row, entry)| {
            let Row::Event(index) = entry else {
                return None;
            };
            matches!(&events[*index].event, Some(Event::UserMessage(message)) if message.uuid == id)
                .then_some((row, *index))
        })
    }

    fn remove(&mut self, row: usize) {
        self.rows.remove(row);
        for position in self
            .tools
            .values_mut()
            .chain(self.streaming.values_mut())
            .chain(self.inline.values_mut())
        {
            if *position > row {
                *position -= 1;
            }
        }
    }

    fn start(&mut self, id: &str, name: &str, registry: &Registry, dirty: &mut BTreeSet<usize>) {
        if registry.hidden(name) {
            self.hidden.insert(id.to_owned());
            return;
        }
        self.hidden.remove(id);
        dirty.insert(self.tool(id));
    }

    fn tool(&mut self, id: &str) -> usize {
        *self.tools.entry(id.to_owned()).or_insert_with(|| {
            self.rows.push(Row::Tool(id.to_owned()));
            self.rows.len() - 1
        })
    }
}
