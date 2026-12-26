use harness_wire::harness::agent::v1::{SessionTool, SlashCommand, SlashCommandKind};

use super::catalog::{availability, command_details, matches};

#[test]
fn a_missing_mcp_definition_is_not_reported_as_loadable() {
    let mut tool = SessionTool {
        reason: "mcp_deferred".into(),
        detail: "not offered by its MCP server now".into(),
        ..Default::default()
    };
    assert_eq!(availability(&tool), "Not offered");
    tool.detail = "deferred: the model loads it with ToolSearch".into();
    assert_eq!(availability(&tool), "Loaded on demand");
    tool.reason = "deferred".into();
    tool.detail.clear();
    assert_eq!(availability(&tool), "Loaded on demand");
    tool.reason.clear();
    tool.offered = true;
    assert_eq!(availability(&tool), "Offered");
}

#[test]
fn search_accepts_namespaced_commands_and_words_from_different_fields() {
    let fields = ["/frontend:test", "Project", "Проверка"];
    assert!(matches("/frontend:t проверка", &fields));
    assert!(matches("test proj", &fields));
    assert!(!matches("test builtin", &fields));
    assert!(matches("", &fields));
}

#[test]
fn shadowed_or_disabled_commands_are_not_presented_as_available() {
    let mut command = SlashCommand {
        name: "build".into(),
        source: "project".into(),
        kind: SlashCommandKind::Skill.into(),
        enabled: true,
        user_invocable: true,
        model_invocable: true,
        ..Default::default()
    };
    assert!(command_details(&command).contains("Available"));
    command.shadowed_by = "personal".into();
    assert!(!command_details(&command).contains("Available"));
    command.shadowed_by.clear();
    command.enabled = false;
    command.problems = vec!["Unknown field".into()];
    let details = command_details(&command);
    assert!(details.contains("Disabled"));
    assert!(details.contains("Unknown field"));
    assert!(!details.contains("Available"));
}

#[gpui::test]
fn mcp_changes_supersede_an_inflight_report_without_reloading_on_every_update(
    cx: &mut gpui::TestAppContext,
) {
    use std::sync::{Arc, RwLock};

    use async_channel::bounded;
    use harness_actions::{Command, Query, Service};
    use harness_session::Session;
    use harness_wire::harness::agent::v1::{SessionEvent, SubscribeResponse, session_event::Event};
    use harness_workspace::Registry;

    cx.update(harness_input::init);
    let (sender, commands) = bounded(4);
    let (_events, updates) = bounded(1);
    let service = Service::new(sender.clone());
    let (shell, cx) = cx.add_window_view(|window, cx| {
        crate::Shell::new(
            sender,
            updates,
            Arc::new(Registry::default()),
            window,
            cx,
            |_, _| panic!("unexpected file action"),
        )
    });
    let session = Arc::new(RwLock::new(Session::new("chat")));
    let context = super::PaneContext {
        shell: shell.downgrade(),
        service,
        session_id: "chat".into(),
        session: Some(session.clone()),
        section: None,
    };
    let pane = cx.update(|window, cx| super::open(context, window, cx));
    cx.run_until_parked();
    let Ok(Command::Query(Query::ListSessionTools(first))) = commands.try_recv() else {
        panic!("missing report request")
    };
    assert_eq!(first.request.session_id, "chat");
    cx.update(|_, cx| cx.notify(pane.entity_id()));
    cx.run_until_parked();
    assert!(commands.is_empty());
    session.write().unwrap().apply(SubscribeResponse {
        event: Some(SessionEvent {
            session_id: "chat".into(),
            event: Some(Event::McpListChanged(Default::default())),
            ..Default::default()
        }),
        ..Default::default()
    });
    cx.update(|_, cx| cx.notify(pane.entity_id()));
    cx.run_until_parked();
    assert!(first.reply.is_closed());
    assert!(matches!(
        commands.try_recv(),
        Ok(Command::Query(Query::ListSessionTools(_)))
    ));
    assert!(commands.is_empty());
}
