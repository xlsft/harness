//! Keep event locations only. A new log invalidates every position.

use harness_wire::harness::agent::v1::{
    BackgroundTask, ListTasksResponse, SessionEvent, SubagentInfo, TaskFinished, TaskNode,
    TaskStarted, WorkflowInfo, WorkflowState, session_event::Event, task_finished::Reason,
};
use std::collections::HashMap;

#[derive(Default)]
pub(super) struct Index {
    pub log: String,
    seen: usize,
    tasks: HashMap<String, Positions>,
    order: Vec<String>,
    agents: HashMap<String, usize>,
    agent_order: Vec<String>,
    workflows: HashMap<String, usize>,
    workflow_order: Vec<String>,
    graph: Option<usize>,
}

#[derive(Default)]
struct Positions {
    start: Option<usize>,
    output: Option<usize>,
    finish: Option<usize>,
}

/// Borrow the RPC snapshot and any subsequent event evidence without copying the task.
pub(super) struct Run<'a> {
    snapshot: Option<&'a BackgroundTask>,
    start: Option<(&'a TaskStarted, &'a str)>,
    pub finish: Option<&'a TaskFinished>,
    pub tail: &'a str,
}

impl<'a> Run<'a> {
    pub fn running(&self) -> bool {
        self.finish.is_none() && self.snapshot.is_none_or(|task| task.running)
    }

    pub fn command(&self) -> &'a str {
        self.start
            .map(|(task, _)| task.command.as_str())
            .or_else(|| self.snapshot.map(|task| task.command.as_str()))
            .unwrap_or_default()
    }

    pub fn started(&self) -> &'a str {
        self.start
            .map(|(_, at)| at)
            .filter(|at| !at.is_empty())
            .or_else(|| self.snapshot.map(|task| task.started_at.as_str()))
            .unwrap_or_default()
    }

    pub fn pid(&self) -> i32 {
        self.start
            .map(|(task, _)| task.pid)
            .filter(|pid| *pid > 0)
            .or_else(|| self.snapshot.map(|task| task.pid))
            .unwrap_or_default()
    }

    pub fn path(&self) -> &'a str {
        self.start
            .map(|(task, _)| task.output_path.as_str())
            .or_else(|| self.snapshot.map(|task| task.output_path.as_str()))
            .unwrap_or_default()
    }

    pub fn outcome(&self) -> Option<(Reason, i32, i64)> {
        if let Some(finish) = self.finish {
            return Some((finish.reason(), finish.exit_code, finish.duration_ms));
        }
        let finished = self.snapshot.filter(|task| !task.running)?;
        Some((
            finished.finish_reason(),
            finished.exit_code,
            finished.duration_ms,
        ))
    }
}

impl Index {
    pub fn update(&mut self, log: &str, events: &[SessionEvent]) -> bool {
        let reset = self.log != log || self.seen > events.len();
        if reset {
            *self = Self {
                log: log.to_owned(),
                ..Default::default()
            };
        }
        for (index, frame) in events.iter().enumerate().skip(self.seen) {
            match frame.event.as_ref() {
                Some(Event::TaskStarted(task)) => {
                    let positions = self.tasks.entry(task.task_id.clone()).or_default();
                    if positions.start.is_none() {
                        self.order.push(task.task_id.clone());
                    }
                    *positions = Positions {
                        start: Some(index),
                        ..Default::default()
                    };
                }
                Some(Event::TaskOutput(task)) => {
                    self.tasks.entry(task.task_id.clone()).or_default().output = Some(index)
                }
                Some(Event::TaskFinished(task)) => {
                    self.tasks.entry(task.task_id.clone()).or_default().finish = Some(index)
                }
                Some(Event::SubagentUpdated(update)) => {
                    if let Some(agent) = &update.agent
                        && self.agents.insert(agent.id.clone(), index).is_none()
                    {
                        self.agent_order.push(agent.id.clone());
                    }
                }
                Some(Event::WorkflowUpdated(update)) => {
                    if let Some(run) = &update.workflow
                        && self.workflows.insert(run.id.clone(), index).is_none()
                    {
                        self.workflow_order.push(run.id.clone());
                    }
                }
                Some(Event::TaskGraphUpdated(_)) => self.graph = Some(index),
                _ => {}
            }
        }
        self.seen = events.len();
        reset
    }

    pub fn runs<'a>(
        &'a self,
        events: &'a [SessionEvent],
        snapshot: Option<&'a ListTasksResponse>,
    ) -> impl Iterator<Item = (&'a str, Run<'a>)> {
        let snapshots: HashMap<_, _> = snapshot
            .into_iter()
            .flat_map(|response| response.tasks.iter())
            .map(|task| (task.task_id.as_str(), task))
            .collect();
        let extra = snapshot
            .into_iter()
            .flat_map(|response| response.tasks.iter())
            .map(|task| task.task_id.as_str())
            .filter(|id| {
                self.tasks
                    .get(*id)
                    .is_none_or(|positions| positions.start.is_none())
            });
        self.order
            .iter()
            .map(String::as_str)
            .chain(extra)
            .map(move |id| {
                let positions = self.tasks.get(id);
                let start = positions.and_then(|p| p.start).and_then(|index| {
                    let frame = events.get(index)?;
                    let Event::TaskStarted(task) = frame.event.as_ref()? else {
                        return None;
                    };
                    Some((task, frame.timestamp.as_str()))
                });
                let event = |index| {
                    events
                        .get(index)
                        .and_then(|frame: &SessionEvent| frame.event.as_ref())
                };
                let finish = match positions.and_then(|p| p.finish).and_then(event) {
                    Some(Event::TaskFinished(task)) => Some(task),
                    _ => None,
                };
                let tail = match positions.and_then(|p| p.output).and_then(event) {
                    Some(Event::TaskOutput(output)) => output.text.as_str(),
                    _ => "",
                };
                (
                    id,
                    Run {
                        snapshot: snapshots.get(id).copied(),
                        start,
                        finish,
                        tail,
                    },
                )
            })
    }

    pub fn agent<'a>(&self, events: &'a [SessionEvent], id: &str) -> Option<&'a SubagentInfo> {
        let Event::SubagentUpdated(update) = events.get(*self.agents.get(id)?)?.event.as_ref()?
        else {
            return None;
        };
        update.agent.as_ref()
    }

    pub fn agents<'a>(
        &'a self,
        events: &'a [SessionEvent],
    ) -> impl Iterator<Item = &'a SubagentInfo> {
        self.agent_order
            .iter()
            .filter_map(|id| self.agent(events, id))
    }

    pub fn workflows<'a>(
        &'a self,
        events: &'a [SessionEvent],
    ) -> impl Iterator<Item = &'a WorkflowInfo> {
        self.workflow_order.iter().filter_map(|id| {
            let Event::WorkflowUpdated(update) =
                events.get(*self.workflows.get(id)?)?.event.as_ref()?
            else {
                return None;
            };
            update.workflow.as_ref()
        })
    }

    pub fn graph<'a>(&self, events: &'a [SessionEvent]) -> &'a [TaskNode] {
        match self
            .graph
            .and_then(|index| events.get(index))
            .and_then(|frame| frame.event.as_ref())
        {
            Some(Event::TaskGraphUpdated(graph)) => &graph.tasks,
            _ => &[],
        }
    }
}

pub(super) fn workflow_running(run: &WorkflowInfo) -> bool {
    matches!(
        run.state(),
        WorkflowState::Unspecified | WorkflowState::Running
    )
}
