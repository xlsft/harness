use std::collections::HashSet;

use harness_wire::harness::agent::v1::{SubagentState, Todo, session_event::Event, todo::Status};

use crate::Session;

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

impl Session {
    /// Count queued or running agents and active tasks linked to an in-progress item.
    pub fn todo_running(&self, todo: &Todo) -> usize {
        let (agents, tasks) = self.todo_work(todo);
        agents + tasks
    }

    /// Return active subagent and background task counts, in that order, for pane navigation.
    pub fn todo_work(&self, todo: &Todo) -> (usize, usize) {
        if self.ended || todo.status() != Status::InProgress {
            return (0, 0);
        }
        (
            todo.agent_ids
                .iter()
                .filter(|id| self.activity.agents.contains(*id))
                .count(),
            todo.task_ids
                .iter()
                .filter(|id| self.activity.tasks.contains(*id))
                .count(),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{
        SessionEvent, SubagentInfo, SubagentUpdated, TaskFinished, TaskStarted,
    };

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

    #[test]
    fn linked_activity_changes_without_replacing_the_todo() {
        let mut session = Session::new("s");
        let event = |seq, event| SessionEvent {
            session_id: "s".into(),
            seq,
            event: Some(event),
            ..Default::default()
        };
        let mut todo = Todo {
            status: Status::InProgress.into(),
            agent_ids: vec!["worker".into()],
            task_ids: vec!["task".into(), "missing".into()],
            ..Default::default()
        };
        session.record(event(
            1,
            Event::SubagentUpdated(SubagentUpdated {
                agent: Some(SubagentInfo {
                    id: "worker".into(),
                    state: SubagentState::Queued.into(),
                    ..Default::default()
                }),
            }),
        ));
        session.record(event(
            2,
            Event::TaskStarted(TaskStarted {
                task_id: "task".into(),
                ..Default::default()
            }),
        ));
        assert_eq!(session.todo_running(&todo), 2);
        assert_eq!(session.todo_work(&todo), (1, 1));
        session.record(event(
            3,
            Event::TaskFinished(TaskFinished {
                task_id: "task".into(),
                ..Default::default()
            }),
        ));
        assert_eq!(session.todo_work(&todo), (1, 0));
        todo.status = Status::Completed.into();
        assert_eq!(session.todo_work(&todo), (0, 0));
    }
}
