use std::collections::{BTreeMap, BTreeSet, HashMap};

use harness_wire::harness::{
    agent::v1::{
        SessionEvent, assistant_delta::Delta, rewind_request::Mode, session_event::Event,
        turn_finished,
    },
    llm::v1::content_block::Block,
};

pub(super) enum Row {
    Event(usize),
    Streaming(BTreeMap<(i32, bool), String>),
    Tool(String),
}

#[derive(Default)]
pub(super) struct Timeline {
    pub rows: Vec<Row>,
    pub seen: usize,
    tools: HashMap<String, usize>,
    streaming: HashMap<String, usize>,
}

impl Timeline {
    /// Return changed positions so the list can keep unrelated measured heights.
    pub fn append(&mut self, events: &[SessionEvent]) -> BTreeSet<usize> {
        let mut dirty = BTreeSet::new();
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
                            self.rows.remove(row);
                            for position in
                                self.tools.values_mut().chain(self.streaming.values_mut())
                            {
                                if *position > row {
                                    *position -= 1
                                }
                            }
                            dirty.extend(row..self.rows.len());
                        }
                    } else if visible {
                        self.rows.push(Row::Event(index));
                    }
                    for part in &message.content {
                        if let Some(Block::ToolUse(tool)) = &part.block {
                            dirty.insert(self.tool(&tool.id));
                        }
                    }
                }
                Event::ToolCallStarted(tool) => {
                    dirty.insert(self.tool(&tool.tool_use_id));
                }
                Event::ToolCallFinished(tool) => {
                    dirty.insert(self.tool(&tool.tool_use_id));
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
                    ) && let Some(start) = self.checkpoint(events, &rewind.checkpoint_id)
                    {
                        dirty.extend(start..self.rows.len());
                        self.rows.truncate(start);
                        self.tools.retain(|_, row| *row < start);
                        self.streaming.retain(|_, row| *row < start);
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
                _ => {}
            }
        }
        self.seen = events.len();
        dirty
    }

    fn checkpoint(&self, events: &[SessionEvent], id: &str) -> Option<usize> {
        self.rows.iter().position(|row| {
            let Row::Event(index) = row else { return false };
            matches!(&events[*index].event, Some(Event::UserMessage(message)) if message.uuid == id)
        })
    }

    fn tool(&mut self, id: &str) -> usize {
        *self.tools.entry(id.to_owned()).or_insert_with(|| {
            self.rows.push(Row::Tool(id.to_owned()));
            self.rows.len() - 1
        })
    }
}
