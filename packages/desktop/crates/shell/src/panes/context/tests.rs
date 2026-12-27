use super::{
    Access, Cursor, access,
    breakdown::{share, tokens, tool_label},
};
use harness_session::Session;
use harness_wire::harness::agent::v1::{
    SessionEvent, SessionFeature, SessionInfo, SessionStatus, SubscribeResponse,
    context_usage::McpTool, session_event::Event,
};

#[test]
fn usage_labels_keep_small_nonzero_shares_visible() {
    assert_eq!(share(5, 0), "0%");
    assert_eq!(share(5, 200_000), "<0.1%");
    assert_eq!(share(10, 10_000), "0.1%");
    assert_eq!(share(250, 1000), "25%");
    assert_eq!(tokens(698_200), "698.2k");
    assert_eq!(tokens(1_000_000), "1M");
    assert_eq!(tokens(956), "956");
}

#[test]
fn mcp_labels_only_show_the_first_description_line() {
    let mut tool = McpTool {
        server: "docs".into(),
        tool: "search".into(),
        description: "  Find pages\nOther text".into(),
        ..Default::default()
    };
    assert_eq!(tool_label(&tool), "docs · Find pages");
    tool.description.clear();
    assert_eq!(tool_label(&tool), "docs · search");
}

#[test]
fn compact_requires_a_supported_idle_local_session() {
    let mut info = SessionInfo {
        status: SessionStatus::Idle as i32,
        ..Default::default()
    };
    assert!(matches!(access(&info, true), Access::Ready));
    assert!(matches!(access(&info, false), Access::Busy));
    info.status = SessionStatus::Working as i32;
    assert!(matches!(access(&info, true), Access::Busy));
    info.status = SessionStatus::Idle as i32;
    info.remote = true;
    info.remote_controllable = true;
    assert!(matches!(access(&info, true), Access::Remote));
    info.remote = false;
    info.archived = true;
    assert!(matches!(access(&info, true), Access::ReadOnly));
    info.archived = false;
    info.unsupported_features
        .push(SessionFeature::Compaction as i32);
    assert!(matches!(access(&info, true), Access::ReadOnly));
    info.unsupported_features
        .push(SessionFeature::ContextBreakdown as i32);
    assert!(matches!(access(&info, true), Access::Unsupported));
}

#[test]
fn new_compactions_trigger_one_refresh_even_while_idle() {
    let mut session = Session::new("s");
    let mut cursor = Cursor::default();
    assert!(cursor.advance(&session));
    assert!(!cursor.advance(&session));
    session.apply(SubscribeResponse {
        event: Some(SessionEvent {
            seq: 1,
            session_id: "s".into(),
            event: Some(Event::Compacted(Default::default())),
            ..Default::default()
        }),
        ..Default::default()
    });
    assert!(cursor.advance(&session));
    assert!(!cursor.advance(&session));
    assert!(cursor.advance(&Session::new("s")));
}

#[test]
fn confirmation_expires_when_the_log_changes_even_at_the_same_length() {
    let mut session = Session::new("s");
    let mut cursor = Cursor::default();
    session.apply(SubscribeResponse {
        log_id: "first".into(),
        ..Default::default()
    });
    cursor.advance(&session);
    assert!(cursor.current(&session));
    session.apply(SubscribeResponse {
        log_id: "second".into(),
        ..Default::default()
    });
    assert!(!cursor.current(&session));
    assert!(cursor.advance(&session));
}
