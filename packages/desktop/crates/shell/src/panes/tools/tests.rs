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
