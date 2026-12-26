use harness_issues::TOOLS;
use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted},
    llm::v1::{ContentBlock, TextBlock, ToolUseBlock, content_block::Block},
};
use harness_workspace::{Context, Icon, Registry, ToolCall};

#[test]
fn issue_target_prefers_the_new_title_and_distinguishes_empty_from_missing() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    for (input, title) in [
        (
            r#"{"operation":"update","id":"APP-9","title":"Résumé","description":"private"}"#,
            "Issues update Résumé",
        ),
        (r#"{"operation":"get","id":"APP-9"}"#, "Issues get APP-9"),
        (
            r#"{"operation":"update","id":"APP-9","title":null}"#,
            "Issues update APP-9",
        ),
        (
            r#"{"operation":"update","id":"APP-9","title":""}"#,
            "Issues update",
        ),
        (r#"{"operation":"list","query":"private"}"#, "Issues list"),
        ("{", "Issues"),
    ] {
        let reference = ToolUseBlock {
            name: "Issues".into(),
            input_json: input.into(),
            ..Default::default()
        };
        let call = ToolCall {
            reference: Some(&reference),
            ..Default::default()
        };
        let card = registry.present(call, Context::default());
        assert_eq!(card.title, title);
        assert_eq!(card.icon, Icon::Named("tasks"));
        assert!(card.actions.is_empty());
    }
}

#[test]
fn notification_cards_distinguish_input_title_from_returned_text() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    for (name, input, title, output, visible, failed) in [
        (
            "ReadNotifications",
            "{}",
            "ReadNotifications Read notifications · No notifications",
            "No notifications are queued.",
            true,
            false,
        ),
        (
            "PushNotification",
            r#"{"title":"Done","body":"private"}"#,
            "PushNotification Done · Notified the user",
            "Sent to the frontends connected to this session.",
            false,
            false,
        ),
        (
            "PushNotification",
            r#"{"title":"Done"}"#,
            "PushNotification Done",
            "InputValidationError: body is required",
            true,
            true,
        ),
    ] {
        let started = ToolCallStarted {
            name: name.into(),
            input_json: input.into(),
            summary: if name == "ReadNotifications" {
                "Read notifications"
            } else {
                "Push notification"
            }
            .into(),
            ..Default::default()
        };
        let finished = ToolCallFinished {
            summary: if name == "ReadNotifications" {
                "No notifications"
            } else if failed {
                "Failed"
            } else {
                "Notified the user"
            }
            .into(),
            is_error: failed,
            content: vec![ContentBlock {
                block: Some(Block::Text(TextBlock {
                    text: output.into(),
                    ..Default::default()
                })),
            }],
            ..Default::default()
        };
        let call = ToolCall {
            started: Some(&started),
            finished: Some(&finished),
            ..Default::default()
        };
        let card = registry.present(call, Context::default());
        assert_eq!(card.icon, Icon::Named("alert"));
        assert_eq!(card.title, title);
        assert_eq!(card.body.as_deref(), visible.then_some(output));
        assert!(card.actions.is_empty());
    }
}

#[test]
fn incomplete_arguments_keep_the_original_summary_and_provider_tools_fall_back() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    for name in ["Issues", "PushNotification", "ReadNotifications"] {
        let mut started = ToolCallStarted {
            name: name.into(),
            summary: "Original target".into(),
            input_json: "{".into(),
            ..Default::default()
        };
        let finished = ToolCallFinished {
            summary: "Finished".into(),
            ..Default::default()
        };
        let present = |started: &ToolCallStarted| {
            registry.present(
                ToolCall {
                    started: Some(started),
                    finished: Some(&finished),
                    ..Default::default()
                },
                Context::default(),
            )
        };
        assert_eq!(
            present(&started).title,
            format!("{name} Original target · Finished")
        );
        started.name.push_str("Custom");
        assert_eq!(present(&started).id, "workspace.generic");
    }
}
