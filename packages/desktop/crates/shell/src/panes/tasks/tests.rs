use super::{Index, Target, view, workflows};
use harness_wire::harness::agent::v1::{
    BackgroundTask, ListTasksResponse, SessionEvent, SubagentInfo, SubagentState, SubagentUpdated,
    TaskFinished, TaskOutput, TaskStarted, WorkflowAgent, WorkflowInfo, session_event::Event,
};

fn frame(event: Event) -> SessionEvent {
    SessionEvent {
        event: Some(event),
        ..Default::default()
    }
}

#[test]
fn only_the_latest_tail_and_terminal_event_override_a_stale_listing() {
    let snapshot = ListTasksResponse {
        tasks: vec![BackgroundTask {
            task_id: "job".into(),
            running: true,
            ..Default::default()
        }],
    };
    let mut events = vec![
        frame(Event::TaskStarted(TaskStarted {
            task_id: "job".into(),
            command: "npm test".into(),
            ..Default::default()
        })),
        frame(Event::TaskOutput(TaskOutput {
            task_id: "job".into(),
            text: "old".into(),
        })),
    ];
    let mut index = Index::default();
    index.update("a", &events);
    let target = Target::Task("job".into());
    assert!(index.running(&target, &events, Some(&snapshot)));
    events.push(frame(Event::TaskOutput(TaskOutput {
        task_id: "job".into(),
        text: "new".into(),
    })));
    events.push(frame(Event::TaskFinished(TaskFinished {
        task_id: "job".into(),
        exit_code: 3,
        ..Default::default()
    })));
    index.update("a", &events);
    assert!(!index.running(&target, &events, Some(&snapshot)));
    let runs: Vec<_> = index.runs(&events, Some(&snapshot)).collect();
    assert_eq!(runs.len(), 1);
    assert_eq!(runs[0].1.command(), "npm test");
    assert_eq!(runs[0].1.tail, "new");
    assert_eq!(runs[0].1.outcome().unwrap().1, 3);
}

#[test]
fn queued_agents_can_stop_until_finished_and_never_survive_a_log_change() {
    let agent = |state: SubagentState| {
        frame(Event::SubagentUpdated(SubagentUpdated {
            agent: Some(SubagentInfo {
                id: "agent".into(),
                state: state.into(),
                ..Default::default()
            }),
        }))
    };
    let mut events = vec![agent(SubagentState::Queued)];
    let mut index = Index::default();
    let target = Target::Agent("agent".into());
    index.update("a", &events);
    assert!(index.running(&target, &events, None));
    events.push(agent(SubagentState::Finished));
    index.update("a", &events);
    assert!(!index.running(&target, &events, None));
    assert_eq!(index.agents(&events).count(), 1);
    assert!(index.update("b", &[]));
    assert_eq!(index.agents(&[]).count(), 0);
}

#[test]
fn undeclared_phases_come_first_and_empty_declared_phases_stay_visible() {
    let run = WorkflowInfo {
        phases: vec!["review".into(), "publish".into()],
        agents: vec![
            WorkflowAgent {
                phase: "review".into(),
                ..Default::default()
            },
            WorkflowAgent {
                phase: "unknown".into(),
                ..Default::default()
            },
        ],
        ..Default::default()
    };
    let groups: Vec<_> = workflows::groups(&run)
        .into_iter()
        .map(|(name, agents)| (name, agents.len()))
        .collect();
    assert_eq!(groups, [("", 1), ("review", 1), ("publish", 0)]);
}

#[test]
fn process_metadata_matches_the_background_pane() {
    assert_eq!(view::home("/Users/dev/Projects"), "~/Projects");
    assert_eq!(view::home("/home/dev"), "~");
    assert_eq!(view::home("/tmp/source"), "/tmp/source");
    assert_eq!(
        view::port("localhost:none http://localhost:4321/path"),
        Some("4321")
    );
    assert_eq!(
        view::tail("0\n1\n2\n3\n4\n5\n6\n7\n8\n9\n\n"),
        "2\n3\n4\n5\n6\n7\n8\n9"
    );
    assert_eq!(view::elapsed(-1, true), "0s");
    assert_eq!(view::elapsed(1250, true), "1.3s");
    assert_eq!(view::elapsed(1250, false), "1s");
    assert_eq!(view::elapsed(10_500, true), "11s");
    assert_eq!(view::elapsed(72_000, false), "1m 12s");
    assert_eq!(view::elapsed(3_840_000, false), "1h 4m");
}

#[test]
fn sharing_uses_the_entire_snapshot_and_preserves_retry_identity() {
    use harness_wire::harness::llm::v1::content_block::Block;
    let mut share = super::share::Share::default();
    assert!(share.begin("s", "id", "  \n").is_none());
    let tail = "0\n1\n2\n3\n4\n5\n6\n7\n8\n9\n";
    let request = share.begin("s", "job-1", tail).unwrap();
    assert_eq!(request.session_id, "s");
    assert_eq!(request.content.len(), 1);
    let Some(Block::Text(block)) = &request.content[0].block else {
        panic!("expected a text block")
    };
    assert_eq!(block.text, format!("[TaskOutput job-1]\n{tail}"));
    assert_eq!(share.begin("s", "job-1", tail).unwrap().uuid, request.uuid);
    share.acknowledge();
    let next = share.begin("s", "job-1", tail).unwrap();
    assert_ne!(next.uuid, request.uuid);
    assert_ne!(
        next.uuid,
        share.begin("s", "job-1", "new tail").unwrap().uuid
    );
}
