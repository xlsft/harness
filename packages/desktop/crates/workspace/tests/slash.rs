use harness_wire::harness::agent::v1::{SlashCommand, SlashCommandKind};
use harness_workspace::slash::{eligible, facts, kind, matches, source, token};

fn command(name: &str) -> SlashCommand {
    SlashCommand {
        name: name.into(),
        enabled: true,
        user_invocable: true,
        model_invocable: true,
        kind: SlashCommandKind::Skill.into(),
        ..Default::default()
    }
}

#[test]
fn only_a_single_command_token_is_completed() {
    assert_eq!(token("  /"), Some("/"));
    assert_eq!(token("/fe:test-1.a_b"), Some("/fe:test-1.a_b"));
    for text in [
        "/abc/def",
        "/cmd ",
        "/cmd arg",
        "/💾",
        "hello /foo",
        "/_bad",
        &format!("/{}", "a".repeat(129)),
    ] {
        assert_eq!(token(text), None);
    }
}

#[test]
fn catalog_order_breaks_ties_and_only_available_commands_participate() {
    let mut commands = [
        "fe:test",
        "test-all",
        "test-one",
        "effort",
        "model",
        "code-review",
        "compact",
    ]
    .map(command);
    commands[6].needs_session = true;
    assert!(eligible(&commands[6], true));
    assert!(!eligible(&commands[6], false));
    let names = |q| {
        matches(&commands, q, false)
            .into_iter()
            .map(|cmd| cmd.name.as_str())
            .collect::<Vec<_>>()
    };
    assert_eq!(names("/").len(), 6);
    assert_eq!(names("/TE"), ["test-all", "test-one", "fe:test"]);
    assert_eq!(names("/cr"), ["code-review"]);
    assert_eq!(names("/efort"), ["effort"]);
    assert_eq!(names("/moddel"), ["model"]);
    assert_eq!(names("/mdoel"), ["model"]);
    assert!(names("/zzz").is_empty());
}

#[test]
fn restrictions_describe_hidden_entries() {
    let mut cmd = command("a");
    cmd.shadowed_by = "organization".into();
    assert!(!eligible(&cmd, true));
    assert_eq!(facts(&cmd).len(), 1);
    cmd.shadowed_by.clear();
    cmd.user_invocable = false;
    assert!(!eligible(&cmd, true));
    assert_eq!(facts(&cmd).len(), 1);
    cmd.model_invocable = false;
    assert!(facts(&cmd).is_empty());
    cmd.user_invocable = true;
    assert_eq!(facts(&cmd).len(), 1);
    cmd.kind = SlashCommandKind::Builtin.into();
    assert!(facts(&cmd).is_empty());
    assert!(!kind(&cmd).is_empty());
    cmd.user_invocable = true;
    cmd.enabled = false;
    assert!(!eligible(&cmd, true));
    assert_eq!(source("custom"), "custom");
}
