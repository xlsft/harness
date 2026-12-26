use crate::{ToolCall, input_json, result_json, tool_name};
use harness_locales::tt;
use harness_wire::harness::agent::v1::PermissionMode;
use serde_json::Value;

/// Share permission names between the composer and tool cards.
pub fn permission_mode_label(mode: PermissionMode) -> &'static str {
    match mode {
        PermissionMode::Unspecified | PermissionMode::Default => tt("permissions.action.ask"),
        PermissionMode::AcceptEdits => tt("permissions.mode.acceptEdits"),
        PermissionMode::Auto => tt("permissions.mode.auto"),
        PermissionMode::Plan => tt("common.label.plan"),
        PermissionMode::DontAsk => tt("permissions.mode.dontAsk"),
        PermissionMode::BypassPermissions => tt("permissions.mode.bypass"),
    }
}

/// Parse bounded tool input, including invocations available only in replay.
pub fn tool_input(call: ToolCall<'_>) -> Option<Value> {
    serde_json::from_str(input_json(call)?).ok()
}

/// Parse only completed, successful results. Failures retain the plain diagnostic.
pub fn tool_result(call: ToolCall<'_>) -> Option<Value> {
    let result = call.finished?;
    if result.is_error || result.interrupted {
        return None;
    }
    serde_json::from_str(result_json(call)?).ok()
}

fn field<'a>(input: &'a Value, key: &str) -> Option<&'a str> {
    input[key]
        .as_str()
        .map(str::trim)
        .filter(|text| !text.is_empty())
}

fn first_field(input: &Value, keys: &[&str]) -> Option<String> {
    keys.iter()
        .find_map(|key| field(input, key))
        .map(str::to_owned)
}

/// Read a nonblank string without coercing other JSON values.
pub fn input_text(call: ToolCall<'_>, key: &str) -> Option<String> {
    Some(field(&tool_input(call)?, key)?.to_owned())
}

/// Find the first nonblank input field in the caller's order.
pub fn input_first(call: ToolCall<'_>, keys: &[&str]) -> Option<String> {
    first_field(&tool_input(call)?, keys)
}

/// The agent's start summary when available.
pub fn summary(call: ToolCall<'_>) -> Option<String> {
    let text = &call.started?.summary;
    (!text.is_empty()).then(|| text.clone())
}

/// Choose the description or the first nonblank target field in declaration order.
pub fn tool_label(call: ToolCall<'_>, fields: &[&str]) -> Option<String> {
    tool_label_with(call, |input| first_field(input, fields))
}

/// Format a tool name and a feature-owned target without parsing input twice.
pub fn tool_label_with(
    call: ToolCall<'_>,
    target: impl FnOnce(&Value) -> Option<String>,
) -> Option<String> {
    let label = tool_input(call).and_then(|input| {
        field(&input, "description")
            .map(str::to_owned)
            .or_else(|| target(&input))
    });
    named_target(call, label)
}

/// Prefix an explicit target or agent summary for tools whose description is private content.
pub fn named_target(call: ToolCall<'_>, target: Option<String>) -> Option<String> {
    let name = tool_name(call);
    let label = target
        .filter(|label| !label.trim().is_empty())
        .or_else(|| summary(call))?;
    if label == name
        || label
            .strip_prefix(name)
            .is_some_and(|suffix| suffix.starts_with(' '))
    {
        return Some(label);
    }
    Some(format!("{name} {label}"))
}

/// Combine ordered input fields with the final summary for compact tool cards.
pub fn tool_summary(call: ToolCall<'_>, fields: &[&str]) -> Option<String> {
    tool_summary_with(call, |input| first_field(input, fields))
}

/// Combine a custom target and the final summary with the same precedence as plain labels.
pub fn tool_summary_with(
    call: ToolCall<'_>,
    target: impl FnOnce(&Value) -> Option<String>,
) -> Option<String> {
    Some(with_summary(call, tool_label_with(call, target)?))
}

/// Append a successful result summary once, preserving the feature's title.
pub fn with_summary(call: ToolCall<'_>, label: String) -> String {
    let Some(result) = call.finished.filter(|result| {
        !result.is_error
            && !result.interrupted
            && !result.summary.is_empty()
            && result.summary != label
    }) else {
        return label;
    };
    format!("{label} · {}", result.summary)
}

/// Hide successful output, preserving plain diagnostics on failure or interruption.
pub fn row_only(call: ToolCall<'_>) -> Option<String> {
    let result = call.finished?;
    (!result.is_error && !result.interrupted).then(String::new)
}

/// Combine adjacent directory and search operations in one cluster.
pub fn search_group(_: ToolCall<'_>) -> Option<String> {
    Some("files.grep".into())
}

/// Compact token counts for transcript and subagent usage labels.
pub fn tokens(count: i64) -> String {
    let (scale, suffix) = match count {
        ..1000 => return count.to_string(),
        1000..10_000 => (100, 'k'),
        10_000..1_000_000 => return format!("{}k", (count + 500) / 1000),
        _ => (100_000, 'M'),
    };
    let tenths = count.saturating_add(scale / 2) / scale;
    if tenths % 10 == 0 {
        return format!("{}{suffix}", tenths / 10);
    }
    format!("{}.{}{suffix}", tenths / 10, tenths % 10)
}
