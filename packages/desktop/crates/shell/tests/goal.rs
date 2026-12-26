#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, VisualTestContext, px, size};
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

fn assert_hidden(cx: &mut VisualTestContext, selector: &'static str, height: f32) {
    // GPUI 0.2 retains selectors from past frames. Shrink past the former banner
    // and verify the composer moved while the removed control did not follow it.
    cx.simulate_resize(size(px(1440.), px(height)));
    cx.run_until_parked();
    assert!(cx.debug_bounds("composer").unwrap().origin.y < px(height));
    assert!(
        cx.debug_bounds(selector)
            .is_none_or(|bounds| bounds.origin.y >= px(height)),
        "{selector} is still in the viewport"
    );
}

#[gpui::test]
fn goal_controls_follow_replay_and_retry_only_the_requested_command(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(1200.)));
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
    assert_hidden(cx, "goal-resume", 960.);
    click(cx, "goal-stop");
    let Ok(Command::Query(Query::SendUserMessage(stop))) = app.commands.try_recv() else {
        panic!("expected goal stop")
    };
    assert_eq!(stop.request.session_id, "chat");
    assert_ne!(stop.request.uuid, retry.request.uuid);
    assert!(
        matches!(&stop.request.content[0].block, Some(Block::Text(text)) if text.text=="/goal stop")
    );
    stop.reply.try_send(Ok(Default::default())).unwrap();
    cx.run_until_parked();
    app.event(3, goal(GoalState::Stopped), cx);
    assert_hidden(cx, "session-goal", 720.);
    click(cx, "composer");
    cx.simulate_keystrokes("enter");
    let Ok(Command::Send(message)) = app.commands.try_recv() else {
        panic!("draft should remain available")
    };
    assert!(matches!(&message.content[0].block, Some(Block::Text(text)) if text.text=="draft"));
}

#[gpui::test]
fn dismissing_a_completed_goal_hides_it_locally(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    app.first_event(goal(GoalState::Met), cx);
    app.finish(cx);
    click(cx, "goal-dismiss");
    assert_hidden(cx, "session-goal", 600.);
    assert!(app.commands.is_empty());
}
