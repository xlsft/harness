//! Shell tool cards and background task observations. Only Bash exposes foreground controls.

mod tasks;
mod timing;

use harness_locales::{format_tt, tt};
use harness_wire::harness::agent::v1::{BackgroundReason, ToolBackground};
use harness_workspace::{
    Action, Command, Context, Icon, ToolCall, ToolPresentation, content, result_json, tool_input,
    tool_name, tool_result,
};
use regex::Regex;
use serde_json::Value;
use std::sync::LazyLock;

const BASH_ID: &str = "shell.bash";

/// Register shell presentations independently of the interactive terminal.
pub const TOOLS: &[ToolPresentation] = &[
    ToolPresentation {
        icon: Icon::Terminal,
        title,
        warning: Some(warning),
        group: |_| Some(BASH_ID.into()),
        body,
        actions: &[
            Action::new(Command::BackgroundToolCall, can_background),
            Action::new(Command::InterruptTurn, can_interrupt),
        ],
        ..ToolPresentation::exact(BASH_ID, "Bash")
    },
    ToolPresentation {
        icon: Icon::Terminal,
        title: powershell,
        warning: Some(warning),
        body: stdout,
        ..ToolPresentation::exact("shell.powershell", "PowerShell")
    },
    ToolPresentation {
        icon: Icon::Terminal,
        title: tasks::output,
        body: stdout,
        ..ToolPresentation::exact("shell.output", "TaskOutput")
    },
    ToolPresentation {
        icon: Icon::Named("clock"),
        title: tasks::monitor,
        body: tasks::row,
        ..ToolPresentation::exact("shell.monitor", "Monitor")
    },
    ToolPresentation {
        icon: Icon::Named("clock"),
        title: tasks::wait,
        body: tasks::row,
        ..ToolPresentation::exact("shell.wait", "Wait")
    },
];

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
    let input = tool_input(call)?;
    let label = ["description", "command"]
        .into_iter()
        .filter_map(|key| input[key].as_str())
        .map(str::trim)
        .find(|label| !label.is_empty())?;
    Some(format!("Bash {label}"))
}

fn command(input: &Value) -> Option<&str> {
    input["command"]
        .as_str()
        .filter(|cmd| !cmd.trim().is_empty())
}

// Failed commands still report exit codes, sandbox status and diagnostic output.
fn command_result(call: ToolCall<'_>) -> Option<Value> {
    serde_json::from_str::<Value>(result_json(call)?)
        .ok()
        .filter(Value::is_object)
}

fn powershell(call: ToolCall<'_>) -> Option<String> {
    let input = tool_input(call)?;
    let command = command(&input)?;
    let mut label = format!("{} {command}", tool_name(call));
    if let Some(finish) = call.finished.filter(|finish| !finish.interrupted) {
        if input["run_in_background"] == true || finish.background.is_some() {
            label.push_str(" · ");
            label.push_str(tt("background"));
        } else if let Some(result) = command_result(call)
            && let Some(code) = result["exitCode"].as_i64()
        {
            label.push_str(" · ");
            label.push_str(&format_tt("exit {0}", &[&code]));
            label.push_str(" · ");
            label.push_str(&timing::elapsed(finish.duration_ms.max(0) as u64));
        }
    }
    Some(label)
}

fn stdout(call: ToolCall<'_>) -> Option<String> {
    let result = tool_result(call)?;
    let output = plain(result["stdout"].as_str()?.to_owned());
    (!output.is_empty()).then_some(output)
}

fn warning(call: ToolCall<'_>) -> Option<String> {
    let result = command_result(call)?;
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
    let input = tool_input(call)?;
    let command = command(&input)?;
    let prompt = format!("$ {command}");
    let Some(finish) = call.finished else {
        return Some(prompt);
    };

    let result = command_result(call);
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
    Some(plain(lines.join("\n")))
}

fn plain(body: String) -> String {
    if !body.contains('\x1b') {
        return body;
    }
    TERMINAL_CODES.replace_all(&body, "").into_owned()
}
