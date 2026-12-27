#[path = "test/fixtures/session.rs"]
mod fixtures;

use fixtures::{SESSION, control};
use harness_session::{Apply, Session};
use harness_wire::harness::agent::v1::{
    BackgroundReason, SessionStatus, SubscribeResponse, session_event::Event,
};

fn replay(session: &mut Session, frames: impl IntoIterator<Item = SubscribeResponse>) {
    for frame in frames {
        let expected = if frame.event.is_some() {
            Apply::Applied
        } else {
            Apply::Control
        };
        assert_eq!(session.apply(frame), expected);
    }
}

#[test]
fn reconnect_resumes_after_the_last_durable_event_and_settles_the_turn() {
    let mut session = Session::new(SESSION);
    assert!(session.subscribe().control);
    replay(&mut session, fixtures::running());
    assert!(session.turn_running());
    assert!(matches!(
        session.events().last().unwrap().event,
        Some(Event::AssistantDelta(_))
    ));

    assert_eq!(session.subscribe().after_seq, 4);
    replay(&mut session, fixtures::resumed());
    assert!(session.caught_up());
    assert!(!session.turn_running());
    assert_eq!(session.info().unwrap().status(), SessionStatus::Idle);
    assert_eq!(
        session
            .events()
            .iter()
            .filter(|entry| matches!(entry.event, Some(Event::AssistantMessage(_))))
            .count(),
        1
    );
    assert_eq!(session.tools().count(), 1);
    assert!(session.tool("t1").unwrap().finished.is_some());
    assert_eq!(session.subscribe().after_seq, 6);
}

#[test]
fn the_live_snapshot_overrides_an_open_turn_in_replay() {
    let mut session = Session::new(SESSION);
    session.subscribe();
    replay(
        &mut session,
        fixtures::running()
            .into_iter()
            .take_while(|frame| frame.session.is_none()),
    );
    assert!(session.turn_running());
    assert_eq!(session.apply(control("log_a", None)), Apply::Control);
    assert!(!session.caught_up());

    assert_eq!(
        session.apply(control("log_a", Some(SessionStatus::Idle))),
        Apply::Control
    );
    assert!(session.caught_up());
    assert!(!session.turn_running());
    assert_eq!(session.subscribe().after_seq, 4);
}

#[test]
fn a_replacement_log_discards_the_stale_transcript_and_pending_decisions() {
    let mut session = Session::new(SESSION);
    session.subscribe();
    replay(&mut session, fixtures::permission());
    assert_eq!(session.pending().count(), 1);

    assert_eq!(session.subscribe().after_seq, 2);
    assert_eq!(session.apply(control("log_b", None)), Apply::ReplayRequired);
    assert_eq!(session.subscribe().after_seq, 0);
    replay(
        &mut session,
        [
            control("log_b", None),
            control("log_b", Some(SessionStatus::Idle)),
        ],
    );
    assert!(session.events().is_empty());
    assert_eq!(session.pending().count(), 0);
    assert_eq!(session.log_id(), "log_b");
    assert!(!session.turn_running());
}

#[test]
fn a_permission_survives_reconnect_until_the_relay_reports_a_decision() {
    let mut session = Session::new(SESSION);
    session.subscribe();
    replay(&mut session, fixtures::permission());
    assert_eq!(session.subscribe().after_seq, 2);
    replay(
        &mut session,
        [
            control("log_a", None),
            control("log_a", Some(SessionStatus::NeedsInput)),
        ],
    );
    let request = session.pending_permissions().next().unwrap();
    assert_eq!(request.request_id, "r1");
    assert_eq!(request.suggested_rules, ["Bash(pnpm test)"]);

    assert_eq!(session.apply(fixtures::resolved()), Apply::Applied);
    assert_eq!(session.pending().count(), 0);
    assert_eq!(session.apply(fixtures::resolved()), Apply::Duplicate);
    assert_eq!(session.pending_permissions().count(), 0);
}

#[test]
fn background_markers_stay_with_their_calls_across_replay() {
    let mut session = Session::new(SESSION);
    session.subscribe();
    session.apply(control("log_a", None));
    let reasons = [
        Some(BackgroundReason::User),
        Some(BackgroundReason::QueuedMessage),
        Some(BackgroundReason::Agent),
        Some(BackgroundReason::Auto),
        None,
    ];
    for (index, reason) in reasons.into_iter().enumerate() {
        replay(&mut session, fixtures::bash(index as i64, reason));
    }
    session.apply(control("log_a", Some(SessionStatus::Idle)));

    assert_eq!(session.tools().count(), reasons.len());
    for (index, reason) in reasons.into_iter().enumerate() {
        let id = format!("t{index}");
        let call = session.tool(&id).unwrap();
        assert_eq!(call.reference.unwrap().id, id);
        assert_eq!(call.started.unwrap().tool_use_id, id);
        let result = call.finished.unwrap();
        assert_eq!(result.tool_use_id, id);
        assert!(!result.is_error && !result.interrupted);
        assert_eq!(
            result
                .background
                .as_ref()
                .map(|task| (task.task_id.clone(), task.reason())),
            reason.map(|reason| (format!("b{index}"), reason))
        );
    }
}

#[test]
fn goal_updates_obey_presence_order_and_log_replacement() {
    use harness_wire::harness::agent::v1::GoalState::{Active, Paused};
    let mut session = Session::new(SESSION);
    replay(
        &mut session,
        [
            control("first", None),
            fixtures::goal(1, Some(Active)),
            fixtures::goal(2, Some(Paused)),
        ],
    );
    assert_eq!(
        session.apply(fixtures::goal(1, Some(Active))),
        Apply::Duplicate
    );
    assert_eq!(session.goal().unwrap().state(), Paused);
    replay(&mut session, [fixtures::goal(3, None)]);
    assert!(session.goal().is_none());
    replay(&mut session, [fixtures::goal(4, Some(Active))]);
    assert_eq!(
        session.apply(control("second", None)),
        Apply::ReplayRequired
    );
    assert!(session.goal().is_none());
}
