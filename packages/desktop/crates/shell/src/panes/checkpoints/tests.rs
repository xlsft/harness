use super::*;
use harness_wire::harness::agent::v1::{
    SessionEvent, SessionInfo, SubscribeResponse, session_event::Event,
};

#[test]
fn restoring_files_requires_a_real_checkpoint_with_tracked_changes() {
    let mut point = Checkpoint::default();
    assert!(!allows(&point, Mode::Conversation));
    point.id = "a".into();
    assert!(allows(&point, Mode::Conversation));
    assert!(!allows(&point, Mode::Code));
    assert!(!allows(&point, Mode::CodeAndConversation));
    point.has_code_changes = true;
    assert!(allows(&point, Mode::Code));
    assert!(allows(&point, Mode::CodeAndConversation));
    assert!(!allows(&point, Mode::Unspecified));
    assert!(!allows(&point, Mode::SummarizeFrom));
}

#[test]
fn response_must_acknowledge_the_selected_mode_and_checkpoint() {
    let request = RewindRequest {
        checkpoint_id: "a".into(),
        mode: Mode::Conversation as i32,
        ..Default::default()
    };
    let mut result = Rewound {
        checkpoint_id: "a".into(),
        mode: Mode::Conversation as i32,
        ..Default::default()
    };
    assert!(acknowledged(&request, &result));
    result.checkpoint_id = "b".into();
    assert!(!acknowledged(&request, &result));
    result.checkpoint_id = "a".into();
    result.set_mode(Mode::Code);
    assert!(!acknowledged(&request, &result));
}

#[test]
fn confirmation_expires_after_new_activity_or_loss_of_control() {
    let mut session = Session::new("s");
    let mut info = SessionInfo {
        id: "s".into(),
        status: SessionStatus::Idle as i32,
        ..Default::default()
    };
    let snapshot = |info| SubscribeResponse {
        log_id: "log".into(),
        session: Some(info),
        ..Default::default()
    };
    session.apply(snapshot(info.clone()));
    let preview = revision(&session, "s");
    assert!(preview.is_some());
    assert!(revision(&session, "other").is_none());
    session.apply(SubscribeResponse {
        event: Some(SessionEvent {
            session_id: "s".into(),
            seq: 1,
            event: Some(Event::TurnStarted(Default::default())),
            ..Default::default()
        }),
        ..Default::default()
    });
    assert!(revision(&session, "s").is_none());
    session.apply(snapshot(info.clone()));
    assert_ne!(preview, revision(&session, "s"));
    info.remote = true;
    session.apply(snapshot(info.clone()));
    assert!(revision(&session, "s").is_none());
    info.remote = false;
    info.unsupported_features
        .push(SessionFeature::Rewind as i32);
    session.apply(snapshot(info));
    assert!(revision(&session, "s").is_none());
}
