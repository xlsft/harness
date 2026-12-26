use std::collections::HashSet;

use harness_wire::harness::agent::v1::{SubagentState, session_event::Event};

/// Count queued agents as active, including older reports with no explicit state.
pub fn subagent_running(state: SubagentState) -> bool {
    matches!(
        state,
        SubagentState::Unspecified | SubagentState::Queued | SubagentState::Running
    )
}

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
                if subagent_running(agent.state()) {
                    self.agents.insert(agent.id.clone());
                } else {
                    self.agents.remove(&agent.id);
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn queued_agents_include_legacy_updates_without_a_state() {
        assert!(subagent_running(SubagentState::Unspecified));
        assert!(subagent_running(SubagentState::Queued));
        assert!(subagent_running(SubagentState::Running));
        assert!(!subagent_running(SubagentState::Finished));
        assert!(!subagent_running(SubagentState::Failed));
        assert!(!subagent_running(SubagentState::Stopped));
        assert!(!subagent_running(SubagentState::Interrupted));
    }
}
