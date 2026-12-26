use harness_computer::TOOLS;
use harness_wire::harness::agent::v1::ToolCallStarted;
use harness_workspace::{Card, Context, Icon, Registry, ToolCall};

fn card(name: &str, input: &str) -> Card {
    let start = ToolCallStarted {
        tool_use_id: "t1".into(),
        name: name.into(),
        input_json: input.into(),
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
fn computer_actions_share_a_group_but_preserve_their_glyphs_and_targets() {
    let menu = card(
        "ComputerMenu",
        r#"{"app":"Notes","path":["File","New Note"]}"#,
    );
    assert_eq!(menu.title, "ComputerMenu Notes: File > New Note");
    assert_eq!(menu.icon, Icon::Named("monitor"));
    assert!(menu.group.is_some());
    for name in ["ComputerClick", "ComputerDrag"] {
        let pointer = card(name, r#"{"app":"Notes"}"#);
        assert_eq!(pointer.group, menu.group);
        assert_eq!(pointer.icon, Icon::Named("cursor"));
        assert_eq!(pointer.title, format!("{name} Notes"));
    }
    let access = card("ComputerAccess", r#"{"apps":["Notes","Calendar"]}"#);
    assert_eq!(access.title, "ComputerAccess Notes, Calendar");
    assert!(access.actions.is_empty());
}

#[test]
fn typing_shows_only_the_first_line_with_a_unicode_safe_limit() {
    let typed = card("ComputerType", r#"{"app":"Notes","text":"first\nsecond"}"#);
    assert_eq!(typed.title, r#"ComputerType Notes: "first""#);
    let input = serde_json::json!({"text": "ё".repeat(90)});
    assert_eq!(
        card("SimulatorType", &input.to_string()).title,
        format!("SimulatorType \"{}\"", "ё".repeat(80))
    );
    assert_eq!(
        card("SimulatorType", r#"{"keys":"Return"}"#).title,
        "SimulatorType Return"
    );
}

#[test]
fn simulator_coordinates_accept_zero_and_fractional_points() {
    let swipe = card(
        "SimulatorSwipe",
        r#"{"from_x":0,"from_y":7.5,"to_x":12,"to_y":0}"#,
    );
    assert_eq!(swipe.title, "SimulatorSwipe 0, 7.5 → 12, 0");
    assert_eq!(swipe.icon, Icon::Named("phone"));
    assert!(swipe.group.is_some());
    assert_ne!(swipe.group, card("ComputerApps", "{}").group);
    assert_eq!(
        card("SimulatorInstall", r#"{"app_path":"/tmp/Example.app/"}"#).title,
        "SimulatorInstall Example.app"
    );
    assert_eq!(
        card("SimulatorScreenshot", "{}").title,
        "SimulatorScreenshot booted device"
    );
}

#[test]
fn demo_preserves_selected_steps_without_joining_the_computer_group() {
    let steps = card("DemoRecording", r#"{"screenshots":[3,1,2]}"#);
    assert_eq!(steps.title, "DemoRecording steps 3, 1, 2");
    assert_eq!(steps.group, None);
    assert_eq!(
        card("DemoRecording", "{}").title,
        "DemoRecording the recorded demo"
    );
    assert_eq!(
        card("DemoSkillSave", r#"{"name":"Notes"}"#).icon,
        Icon::Named("page")
    );
    assert_eq!(card("DemoUnknown", "{}").id, "workspace.generic");
}

#[test]
fn description_takes_priority_and_invalid_inputs_do_not_expose_payloads() {
    assert_eq!(
        card(
            "ComputerType",
            r#"{"description":"  Fill search  ","app":"Notes","text":"first"}"#
        )
        .title,
        "ComputerType Fill search"
    );
    for (tool, input) in [
        ("ComputerMenu", r#"{"app":"Notes","path":{"label":"File"}}"#),
        ("SimulatorSwipe", r#"{"from_x":0}"#),
        ("ComputerType", r#"{"app":"Notes","text":"unfinished"#),
    ] {
        assert_eq!(card(tool, input).title, tool);
    }
}
