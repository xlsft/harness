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
    Streaming(Stream),
    Shell(crate::shell::Run),
    Tool(String),
    Presentation { module: usize, event: usize },
}

pub(super) struct Stream {
    pub first: usize,
    pub blocks: BTreeMap<(usize, bool), String>,
    thought: Option<(usize, usize)>,
}

impl Stream {
    fn finish(
        &mut self,
        events: &[SessionEvent],
        end: usize,
        durations: &mut HashMap<(usize, usize), i64>,
    ) {
        let Some((part, start)) = self.thought.take() else {
            return;
        };
        let parse = |index: usize| chrono::DateTime::parse_from_rfc3339(&events[index].timestamp);
        if let (Ok(start), Ok(end)) = (parse(start), parse(end)) {
            let millis = (end - start).num_milliseconds();
            if millis > 0 {
                durations.insert((self.first, part), ((millis + 500) / 1000).max(1));
            }
        }
    }
}

#[derive(Default)]
pub(super) struct Timeline {
    pub answers: HashMap<usize, usize>,
    origins: HashMap<usize, usize>,
    durations: HashMap<(usize, usize), i64>,
    pub rows: Vec<Row>,
    pub seen: usize,
    tools: HashMap<String, usize>,
    pub shells: HashMap<String, usize>,
    pub parallel: HashMap<String, usize>,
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
                Event::UserShellStarted(start) => {
                    let row = self.shell(&start.command_id);
                    if let Row::Shell(run) = &mut self.rows[row] {
                        run.start.get_or_insert(index);
                        dirty.insert(row);
                    }
                }
                Event::UserShellOutput(output) => {
                    if let Some(&row) = self.shells.get(&output.command_id)
                        && let Row::Shell(run) = &mut self.rows[row]
                        && run.finish.is_none()
                    {
                        run.append(&output.text);
                        dirty.insert(row);
                    }
                }
                Event::UserShellFinished(finish) => {
                    let row = self.shell(&finish.command_id);
                    if let Row::Shell(run) = &mut self.rows[row] {
                        run.finish = Some(index);
                        run.clear();
                        dirty.insert(row);
                    }
                }
                Event::AssistantDelta(delta) => {
                    let (thinking, text) = match &delta.delta {
                        Some(Delta::Text(text)) => (false, text),
                        Some(Delta::Thinking(text)) => (true, text),
                        _ => continue,
                    };
                    let Ok(part) = usize::try_from(delta.index) else {
                        continue;
                    };
                    let row = *self
                        .streaming
                        .entry(delta.message_id.clone())
                        .or_insert_with(|| {
                            self.rows.push(Row::Streaming(Stream {
                                first: index,
                                blocks: BTreeMap::new(),
                                thought: None,
                            }));
                            self.rows.len() - 1
                        });
                    if let Row::Streaming(stream) = &mut self.rows[row] {
                        if !stream.blocks.contains_key(&(part, thinking)) {
                            stream.finish(events, index, &mut self.durations);
                            if thinking {
                                stream.thought = Some((part, index));
                            }
                        }
                        stream
                            .blocks
                            .entry((part, thinking))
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
                                    | Block::Image(_)
                                    | Block::Document(_)
                            )
                        ) || matches!(&part.block, Some(Block::Thinking(thought)) if !thought.thinking.is_empty())
                    });
                    if let Some(row) = self.streaming.remove(&message.message_id) {
                        if let Row::Streaming(stream) = &mut self.rows[row] {
                            stream.finish(events, index, &mut self.durations);
                            if visible {
                                self.origins.insert(index, stream.first);
                            }
                        }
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
                    let calls = message.content.iter().filter_map(|part| {
                        let Block::ToolUse(tool) = part.block.as_ref()? else {
                            return None;
                        };
                        (!registry.hidden(&tool.name)).then_some(tool)
                    });
                    let parallel = calls.take(2).count() == 2;
                    for part in &message.content {
                        if let Some(Block::ToolUse(tool)) = &part.block {
                            self.start(&tool.id, &tool.name, registry, &mut dirty);
                            if parallel && self.tools.contains_key(&tool.id) {
                                self.parallel.insert(tool.id.clone(), index);
                            }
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
                        self.shells.retain(|_, row| *row < start);
                        self.answers.retain(|_, end| *end < event);
                        self.parallel.retain(|_, frame| *frame < event);
                        self.streaming.retain(|_, row| *row < start);
                        self.inline.retain(|_, row| *row < start);
                    }
                    self.rows.push(Row::Event(index));
                }
                Event::TurnFinished(turn) => {
                    if let Some((last, _)) = crate::speech::answer(events, index) {
                        self.answers.insert(last, index);
                    }
                    if matches!(
                        turn.result(),
                        turn_finished::Result::ErrorDuringExecution
                            | turn_finished::Result::ErrorMaxTurns
                            | turn_finished::Result::Interrupted
                    ) {
                        self.rows.push(Row::Event(index));
                    }
                }
                Event::SlashCommandResult(result) if !result.text.is_empty() => {
                    self.rows.push(Row::Event(index));
                }
                Event::SkillInvoked(skill) if skill.tool_use_id.is_empty() => {
                    self.rows.push(Row::Event(index));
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

    pub fn origin(&self, event: usize) -> usize {
        self.origins.get(&event).copied().unwrap_or(event)
    }

    pub fn elapsed(&self, key: (usize, usize)) -> Option<i64> {
        self.durations.get(&key).copied()
    }

    pub fn position(&self, origin: usize) -> Option<usize> {
        self.rows.iter().position(|row| match row {
            Row::Streaming(stream) => stream.first == origin,
            Row::Event(index) => self.origin(*index) == origin,
            _ => false,
        })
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
            .chain(self.shells.values_mut())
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

    fn shell(&mut self, id: &str) -> usize {
        *self.shells.entry(id.to_owned()).or_insert_with(|| {
            self.rows.push(Row::Shell(Default::default()));
            self.rows.len() - 1
        })
    }

    fn tool(&mut self, id: &str) -> usize {
        *self.tools.entry(id.to_owned()).or_insert_with(|| {
            self.rows.push(Row::Tool(id.to_owned()));
            self.rows.len() - 1
        })
    }
}
