use std::collections::HashSet;

use harness_wire::harness::agent::v1::{SubagentState, session_event::Event};

/// Background work can outlive its parent turn, including after an interrupt.
#[derive(Default)]
pub(super) struct Activity {
    tasks: HashSet<String>,
    agents: HashSet<String>,
}

impl Activity {
    pub(super) fn active(&self) -> bool {
        !self.tasks.is_empty() || !self.agents.is_empty()
    }

    pub(super) fn record(&mut self, event: &Event) {
        match event {
            Event::TaskStarted(task) => {
                self.tasks.insert(task.task_id.clone());
            }
            Event::TaskFinished(task) => {
                self.tasks.remove(&task.task_id);
            }
            Event::SubagentUpdated(update) => {
                let Some(agent) = &update.agent else { return };
                if matches!(
                    agent.state(),
                    SubagentState::Queued | SubagentState::Running
                ) {
                    self.agents.insert(agent.id.clone());
                } else {
                    self.agents.remove(&agent.id);
                }
            }
            _ => {}
        }
    }
}
