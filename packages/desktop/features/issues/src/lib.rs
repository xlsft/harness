//! Present issue tracker operations and notification calls without invoking either service.

use harness_workspace::{
    Icon, ToolCall, ToolPresentation, input_text, named_target, row_only, tool_input, with_summary,
};

/// Install the three exact wire names without claiming provider-specific tools.
pub const TOOLS: &[ToolPresentation] = &[
    ToolPresentation {
        icon: Icon::Named("tasks"),
        title: |call| title(call, issue_target(call)),
        ..ToolPresentation::exact("issues.operation", "Issues")
    },
    ToolPresentation {
        icon: Icon::Named("alert"),
        body: row_only,
        title: |call| title(call, input_text(call, "title")),
        ..ToolPresentation::exact("notifications.push", "PushNotification")
    },
    ToolPresentation {
        icon: Icon::Named("alert"),
        title: |call| title(call, None),
        ..ToolPresentation::exact("notifications.read", "ReadNotifications")
    },
];

fn title(call: ToolCall<'_>, target: Option<String>) -> Option<String> {
    Some(with_summary(call, named_target(call, target)?))
}

fn issue_target(call: ToolCall<'_>) -> Option<String> {
    let input = tool_input(call)?;
    let operation = input["operation"].as_str().unwrap_or_default();
    let target = input["title"]
        .as_str()
        .or_else(|| input["id"].as_str())
        .unwrap_or_default();
    match (operation, target) {
        ("", "") => None,
        ("", value) | (value, "") => Some(value.to_owned()),
        _ => Some(format!("{operation} {target}")),
    }
}
