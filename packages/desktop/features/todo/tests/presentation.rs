#[path = "test/fixtures/plan.rs"]
mod fixtures;

use fixtures::plan;
use harness_todo::{TOOLS, placement};
use harness_wire::harness::agent::v1::{session_event::Event, todo::Status};
use harness_workspace::{Placement, Registry};

#[test]
fn only_unfinished_plans_stay_below_the_conversation() {
    for status in [Status::Pending, Status::InProgress, Status::Unspecified] {
        assert_eq!(
            placement(&plan(&[Status::Completed, status])),
            Some(Placement::Pinned)
        );
    }
    assert_eq!(
        placement(&plan(&[Status::Completed])),
        Some(Placement::Inline)
    );
    assert_eq!(placement(&plan(&[])), Some(Placement::Remove));
    assert_eq!(placement(&Event::TaskStarted(Default::default())), None);
}

#[test]
fn only_the_plan_replaces_its_tool_call() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    assert!(registry.hidden("TodoWrite"));
    assert!(!Registry::default().hidden("TodoWrite"));
    for name in [
        "TaskInput",
        "TaskStop",
        "TaskGraphList",
        "Task",
        "TodoWriteExtra",
    ] {
        assert!(!registry.hidden(name));
    }
}

#[test]
fn task_input_shows_summaries_without_displaying_stdin() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let start = fixtures::input();
    let end = fixtures::sent();
    let call = harness_workspace::ToolCall {
        started: Some(&start),
        finished: Some(&end),
        ..Default::default()
    };
    let card = registry.present(call, Default::default());
    assert_eq!(card.title, "TaskInput Send input to abc · Wrote to abc");
    assert_eq!(card.body, None);
    assert!(card.actions.is_empty());
}

#[test]
fn running_tasks_allow_only_turn_interruption() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let start = fixtures::input();
    let call = harness_workspace::ToolCall {
        started: Some(&start),
        ..Default::default()
    };
    let context = harness_workspace::Context {
        interruptible: true,
        ..Default::default()
    };
    assert!(
        registry
            .present(call, Default::default())
            .actions
            .is_empty()
    );
    assert_eq!(
        registry.present(call, context).actions,
        [harness_workspace::Command::InterruptTurn]
    );
}
