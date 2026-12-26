use harness_locales::{format_tt, tt};
use harness_workspace::{ToolCall, tool_input, tool_name, tool_result};
use serde_json::Value;

use crate::timing;

/// A valid observation fits in its header. Retain the generic body on failures.
pub(super) fn row(call: ToolCall<'_>) -> Option<String> {
    let result = tool_result(call)?;
    (result["met"].is_boolean() || result["persistent"].is_boolean()).then(String::new)
}

fn task(input: &Value) -> Option<String> {
    let id = input["task_id"].as_str().filter(|id| !id.is_empty())?;
    Some(format_tt("tools.bash.task.target", &[&id]))
}

fn pattern(input: &Value) -> String {
    input["pattern"]
        .as_str()
        .filter(|pattern| !pattern.is_empty())
        .map(|pattern| format!(" /{pattern}/"))
        .unwrap_or_default()
}

/// Show which command or task emits notifications and when monitoring ends.
pub(super) fn monitor(call: ToolCall<'_>) -> Option<String> {
    let input = tool_input(call)?;
    let target = task(&input).or_else(|| input["command"].as_str().map(str::to_owned))?;
    let mut label = format!("{} {target}{}", tool_name(call), pattern(&input));
    if let Some(persistent) = tool_result(call).and_then(|result| result["persistent"].as_bool()) {
        label.push_str(" · ");
        label.push_str(if persistent {
            tt("tools.bash.monitor.watching")
        } else {
            tt("tools.monitor.firstMatch")
        });
    }
    Some(label)
}

fn condition(input: &Value) -> Option<String> {
    if let Some(port) = input["port"].as_u64() {
        let address = match input["host"].as_str() {
            Some(host) if !host.is_empty() => format!("{host}:{port}"),
            _ => port.to_string(),
        };
        return Some(format_tt("tools.wait.port", &[&address]));
    }
    if let Some(task) = task(input) {
        return Some(format!("{task}{}", pattern(input)));
    }
    let file = input["path"]
        .as_str()?
        .rsplit(['/', '\\'])
        .next()
        .filter(|name| !name.is_empty())?;
    let target = if input["changed"] == true {
        format_tt("tools.wait.pathChange", &[&file])
    } else {
        file.to_owned()
    };
    Some(format!("{target}{}", pattern(input)))
}

/// A completed Wait that reached its time limit is a successful timer.
pub(super) fn wait(call: ToolCall<'_>) -> Option<String> {
    let input = tool_input(call)?;
    let mut label = tool_name(call).to_owned();
    if let Some(ms) = input["timeout"].as_u64() {
        label.push(' ');
        label.push_str(&format_tt("tools.wait.limit", &[&timing::limit(ms)]));
        label.push_str(" ·");
    }
    label.push(' ');
    label.push_str(&condition(&input)?);
    if let Some(result) = tool_result(call)
        && let Some(met) = result["met"].as_bool()
    {
        let ms = result["elapsed_ms"]
            .as_u64()
            .or_else(|| u64::try_from(call.finished?.duration_ms).ok())?;
        let elapsed = timing::elapsed(ms);
        label.push_str(" · ");
        if met {
            label.push_str(tt("tools.wait.ready"));
            label.push_str(" · ");
            label.push_str(&elapsed);
        } else {
            label.push_str(&format_tt("tools.wait.elapsed", &[&elapsed]));
        }
    }
    Some(label)
}

/// A TaskOutput read can complete while the underlying task continues running.
pub(super) fn output(call: ToolCall<'_>) -> Option<String> {
    let input = tool_input(call)?;
    let id = input["task_id"].as_str().filter(|id| !id.is_empty())?;
    let mut label = format!("{} {id}{}", tool_name(call), pattern(&input));
    if let Some(result) = tool_result(call) {
        let state = match result["status"].as_str() {
            Some("running") => tt("process.status.running").to_owned(),
            Some("killed") => tt("process.status.killed").to_owned(),
            Some("exited") => format_tt(
                "process.status.exitCode",
                &[&result["exit_code"].as_i64().unwrap_or_default()],
            ),
            _ => return Some(label),
        };
        label.push_str(" · ");
        label.push_str(&state);
        if result["timed_out"] == true {
            label.push_str(" · ");
            label.push_str(tt("process.status.timedOut"));
        }
    }
    Some(label)
}
