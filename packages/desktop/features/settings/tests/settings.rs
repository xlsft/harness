use harness_locales::tt;
use harness_settings::TOOLS;
use harness_wire::harness::agent::v1::ToolCallStarted;
use harness_workspace::{Card, Context, Registry, ToolCall};

fn present(name: &str, input: &str) -> Card {
    let start = ToolCallStarted {
        name: name.into(),
        input_json: input.into(),
        summary: "fallback".into(),
        ..Default::default()
    };
    Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            started: Some(&start),
            ..Default::default()
        },
        Context::default(),
    )
}

#[test]
fn settings_preserve_boolean_false_and_unquoted_text() {
    assert_eq!(
        present("SettingsGet", "{}").title,
        format!("SettingsGet {}", tt("pane.settings.title"))
    );
    assert_eq!(
        present("SettingsGet", r#"{"key":"theme"}"#).title,
        "SettingsGet theme"
    );
    for (input, title) in [
        (
            r#"{"key":"notifications","value":false}"#,
            "SettingsSet notifications = false",
        ),
        (
            r#"{"key":"theme","value":"dark"}"#,
            "SettingsSet theme = dark",
        ),
    ] {
        let card = present("SettingsSet", input);
        assert_eq!(card.title, title);
        assert!(card.actions.is_empty());
    }
}

#[test]
fn sleep_requires_an_explicit_boolean() {
    for (input, label) in [
        (r#"{"enabled":true}"#, tt("settings.power.preventSleep")),
        (r#"{"enabled":false}"#, tt("settings.power.restoreSleep")),
    ] {
        assert_eq!(
            present("KeepAwake", input).title,
            format!("KeepAwake {label}")
        );
    }
    assert_eq!(present("KeepAwake", "{}").title, "KeepAwake fallback");
}

#[test]
fn skill_and_memory_use_only_their_legacy_target_fields() {
    assert_eq!(
        present("Skill", r#"{"skill":"review","args":"--staged"}"#).title,
        "Skill /review --staged"
    );
    assert_eq!(present("Skill", "{}").title, "Skill /fallback");
    assert_eq!(
        present(
            "Memory",
            r#"{"command":"read","name":"notes","content":"hidden"}"#
        )
        .title,
        "Memory read notes"
    );
    assert_eq!(
        present("Memory", r#"{"command":"list"}"#).title,
        "Memory list"
    );
    assert_eq!(present("Memory", "{}").title, "Memory fallback");
}

#[test]
fn unknown_or_malformed_updates_stay_generic() {
    assert_eq!(present("SettingsSet", "{").title, "SettingsSet fallback");
    assert_eq!(
        present("SettingsSet", r#"{"key":"theme","value":null}"#).title,
        "SettingsSet fallback"
    );
    assert_eq!(present("SettingsSetExtra", "{}").id, "workspace.generic");
}

#[test]
fn declarations_use_the_legacy_icons_and_model_description() {
    for (name, icon) in [
        ("SettingsGet", "settings"),
        ("SettingsSet", "settings"),
        ("KeepAwake", "sun"),
        ("Skill", "page"),
        ("Memory", "history"),
    ] {
        let card = present(name, r#"{"description":" Check preferences "}"#);
        assert_eq!(card.icon, harness_workspace::Icon::Named(icon));
        assert_eq!(card.title, format!("{name} Check preferences"));
        assert!(card.actions.is_empty());
    }
}
