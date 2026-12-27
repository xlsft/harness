use harness_wire::harness::agent::v1::{
    Todo, TodosUpdated, ToolCallFinished, ToolCallStarted, session_event::Event, todo::Status,
};

pub fn plan(statuses: &[Status]) -> Event {
    Event::TodosUpdated(TodosUpdated {
        todos: statuses
            .iter()
            .enumerate()
            .map(|(index, status)| Todo {
                content: format!("Step {index}"),
                active_form: format!("Running step {index}"),
                status: *status as i32,
                ..Default::default()
            })
            .collect(),
    })
}

pub fn input() -> ToolCallStarted {
    ToolCallStarted {
        name: "TaskInput".into(),
        tool_use_id: "tool-1".into(),
        input_json: r#"{"task_id":"abc","input":"private stdin"}"#.into(),
        summary: "Send input to abc".into(),
    }
}

pub fn sent() -> ToolCallFinished {
    ToolCallFinished {
        tool_use_id: "tool-1".into(),
        summary: "Wrote to abc".into(),
        ..Default::default()
    }
}
