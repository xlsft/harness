#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::TestAppContext;
use harness_actions::{Command, Query};
use harness_wire::harness::{
    agent::v1::{Goal, GoalState, GoalUpdated, session_event::Event},
    llm::v1::content_block::Block,
};
use replay::{Replay, click};

fn goal(state: GoalState) -> Event {
    Event::GoalUpdated(GoalUpdated {
        goal: Some(Goal {
            state: state.into(),
            condition: "Complete the review".into(),
            started_at: "2026-10-02T10:00:00Z".into(),
            turns: 3,
            max_turns: 3,
            ..Default::default()
        }),
    })
}

#[gpui::test]
fn goal_controls_follow_replay_and_retry_only_the_requested_command(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.open(cx);
    app.first_event(goal(GoalState::CapReached), cx);
    assert!(cx.debug_bounds("goal-resume").is_none());
    app.finish(cx);
    assert!(cx.debug_bounds("goal-stop").is_some());
    cx.simulate_keystrokes("d r a f t");
    click(cx, "goal-resume");
    let Ok(Command::Query(Query::SendUserMessage(call))) = app.commands.try_recv() else {
        panic!("expected goal resume")
    };
    assert_eq!(call.request.session_id, "chat");
    assert!(
        matches!(&call.request.content[0].block, Some(Block::Text(text)) if text.text=="/goal resume")
    );
    click(cx, "goal-resume");
    assert!(app.commands.is_empty());
    call.reply.try_send(Err("offline".into())).unwrap();
    cx.run_until_parked();
    click(cx, "goal-resume");
    let Ok(Command::Query(Query::SendUserMessage(retry))) = app.commands.try_recv() else {
        panic!("expected retry")
    };
    assert_eq!(retry.request, call.request);
    retry.reply.try_send(Ok(Default::default())).unwrap();
    cx.run_until_parked();
    app.event(2, goal(GoalState::Active), cx);
    assert!(cx.debug_bounds("goal-resume").is_none());
    assert!(cx.debug_bounds("goal-stop").is_some());
    app.event(3, goal(GoalState::Met), cx);
    click(cx, "goal-dismiss");
    assert!(cx.debug_bounds("session-goal").is_none());
    app.event(4, goal(GoalState::Stopped), cx);
    assert!(cx.debug_bounds("session-goal").is_none());
    click(cx, "composer");
    cx.simulate_keystrokes("enter");
    let Ok(Command::Send(message)) = app.commands.try_recv() else {
        panic!("draft should remain available")
    };
    assert!(matches!(&message.content[0].block, Some(Block::Text(text)) if text.text=="draft"));
}
