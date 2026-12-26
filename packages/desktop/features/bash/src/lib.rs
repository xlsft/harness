//! Agent Bash cards. Interactive terminals and user shell commands have separate lifecycles.

use harness_locales::{format_tt, tt};
use harness_wire::harness::agent::v1::{BackgroundReason, ToolBackground};
use harness_workspace::{
    Action, Command, Context, Icon, Matcher, ToolCall, ToolPresentation, content, input_json,
    result_json,
};
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

const BASH_ID: &str = "shell.bash";

/// Register the Bash card and its foreground-only actions in the workspace.
pub const TOOLS: &[ToolPresentation] = &[ToolPresentation {
    id: BASH_ID,
    matches: Matcher::Exact("Bash"),
    icon: Icon::Terminal,
    title,
    warning: Some(warning),
    group: |_| Some(BASH_ID.into()),
    body,
    actions: &[
        Action::new(Command::BackgroundToolCall, can_background),
        Action::new(Command::InterruptTurn, can_interrupt),
    ],
}];

fn can_interrupt(call: ToolCall<'_>, context: Context) -> bool {
    context.interruptible
        && call.finished.is_none()
        && call
            .started
            .is_some_and(|start| !start.tool_use_id.is_empty())
}

fn can_background(call: ToolCall<'_>, context: Context) -> bool {
    !context.remote && can_interrupt(call, context)
}

fn title(call: ToolCall<'_>) -> Option<String> {
    let input: Value = serde_json::from_str(input_json(call)?).ok()?;
    let label = ["description", "command"]
        .into_iter()
        .filter_map(|key| input[key].as_str())
        .map(str::trim)
        .find(|label| !label.is_empty())?;
    Some(format!("Bash {label}"))
}

fn warning(call: ToolCall<'_>) -> Option<String> {
    let result: Value = serde_json::from_str(result_json(call)?).ok()?;
    (result["sandbox"] == "outside").then(|| tt("Outside the sandbox").into())
}

// Older and backgrounded results may retain the terminal control sequences stripped
// by the current sidecar on foreground completion (packages/client/tools/ansi.go).
static TERMINAL_CODES: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\x1b\[[0-9;:?<=>!]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()*+][0-9A-Za-z]|\x1b[=>78DEHMNOZc]").unwrap()
});

fn background_note(background: &ToolBackground) -> String {
    let id = &background.task_id;
    match background.reason() {
        BackgroundReason::User => format_tt("You moved the command to background task {0}.", &[id]),
        BackgroundReason::QueuedMessage => format_tt(
            "The command moved to background task {0} to deliver your message.",
            &[id],
        ),
        BackgroundReason::Auto => format_tt(
            "The command moved to background task {0} after its timeout.",
            &[id],
        ),
        BackgroundReason::Agent => format_tt("The agent started background task {0}.", &[id]),
        BackgroundReason::Unspecified => format_tt("Background task {0}.", &[id]),
    }
}

fn body(call: ToolCall<'_>) -> Option<String> {
    let input: Value = serde_json::from_str(input_json(call)?).ok()?;
    let command = input["command"]
        .as_str()
        .filter(|cmd| !cmd.trim().is_empty())?;
    let prompt = format!("$ {command}");
    let Some(finish) = call.finished else {
        return Some(prompt);
    };

    let result = result_json(call)
        .and_then(|json| serde_json::from_str::<Value>(json).ok())
        .filter(Value::is_object);
    if result.is_none() && finish.background.is_none() {
        return None;
    }
    let field = |key: &str| {
        result
            .as_ref()
            .and_then(|fields| fields[key].as_str())
            .unwrap_or_default()
    };
    let output = [field("stdout"), field("stderr")]
        .into_iter()
        .map(|stream| stream.trim_end_matches('\n'))
        .filter(|stream| !stream.is_empty())
        .collect::<Vec<_>>()
        .join("\n");

    let text = content(call).unwrap_or_default();
    let mut note = text.trim_end();
    // The sidecar includes both streams, cwd and sandbox advice in the model's
    // text. Keep new diagnostics once, in order, after the structured output.
    for suffix in [field("sandboxNote"), field("cwdNote")] {
        if let Some(rest) = note.strip_suffix(suffix) {
            note = rest.trim_end();
        }
    }
    if let Some(rest) = note.strip_prefix(output.trim_end()) {
        note = rest.trim_start_matches('\n');
    }

    let mut lines = vec![prompt.as_str(), output.as_str(), note];
    let background = finish
        .background
        .as_ref()
        .filter(|task| !task.task_id.is_empty() && !note.contains(&task.task_id))
        .map(background_note);
    lines.extend(background.as_deref());
    lines.extend([field("cwdNote"), field("sandboxDenied")]);
    lines.retain(|line| !line.is_empty());
    let body = lines.join("\n");
    if !body.contains('\x1b') {
        return Some(body);
    }
    Some(TERMINAL_CODES.replace_all(&body, "").into_owned())
}
