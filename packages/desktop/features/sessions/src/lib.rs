//! Session links, chapter headings and session controls in a replayed transcript.

use harness_locales::{format_tt, tt};
use harness_wire::harness::agent::v1::PermissionMode;
use harness_workspace::{
    Icon, ToolCall, ToolPresentation, input_text, permission_mode_label, row_only, tool_input,
    tool_label, tool_label_with, tool_result,
};
use serde_json::Value;

/// Contribute only the known session tools, leaving future wire names to the generic renderer.
pub const TOOLS: &[ToolPresentation] = &[
    launch("sessions.start", "SessionStart"),
    launch("sessions.handoff", "SessionHandoff"),
    ToolPresentation {
        icon: Icon::Named("list"),
        body: session_list,
        ..ToolPresentation::exact("sessions.list", "SessionList")
    },
    ToolPresentation {
        icon: Icon::Named("session"),
        title: |call| tool_label(call, &["to"]),
        body: row_only,
        ..ToolPresentation::exact("sessions.send", "SessionSend")
    },
    ToolPresentation {
        icon: Icon::Named("archive"),
        title: |call| tool_label(call, &["id"]),
        body: row_only,
        ..ToolPresentation::exact("sessions.archive", "SessionArchive")
    },
    ToolPresentation {
        icon: Icon::Named("close"),
        title: |call| tool_label(call, &["task_id"]),
        body: row_only,
        ..ToolPresentation::exact("sessions.dismiss", "SessionDismiss")
    },
    ToolPresentation {
        icon: Icon::Named("flag"),
        title: |call| input_text(call, "title"),
        body: |call| {
            if call
                .finished
                .is_some_and(|result| result.is_error || result.interrupted)
            {
                return None;
            }
            input_text(call, "summary").or_else(|| row_only(call))
        },
        ..ToolPresentation::exact("sessions.chapter", "MarkChapter")
    },
    control("sessions.model", "SessionSetModel", |call| {
        tool_label_with(call, |input| {
            Some(format_tt(
                "tools.session.model",
                &[&input["model"].as_str()?],
            ))
        })
    }),
    control("sessions.effort", "SessionSetEffort", |call| {
        tool_label_with(call, |input| {
            Some(format_tt(
                "tools.session.effort",
                &[&input["effort"].as_str()?],
            ))
        })
    }),
    control("sessions.title", "SessionSetTitle", |call| {
        tool_label_with(call, |input| {
            Some(format_tt(
                "tools.session.title",
                &[&input["title"].as_str()?],
            ))
        })
    }),
    control("sessions.mode", "SessionSetMode", |call| {
        tool_label_with(call, |input| {
            Some(format_tt(
                "tools.session.mode",
                &[&mode_label(input["mode"].as_str()?)],
            ))
        })
    }),
    context("sessions.context", "SessionContext"),
    context("sessions.read", "SessionRead"),
    context("sessions.search", "SessionSearch"),
];

const fn context(id: &'static str, name: &'static str) -> ToolPresentation {
    ToolPresentation {
        title: |call| tool_label(call, &[]),
        ..ToolPresentation::exact(id, name)
    }
}

const fn control(
    id: &'static str,
    name: &'static str,
    title: fn(ToolCall<'_>) -> Option<String>,
) -> ToolPresentation {
    ToolPresentation {
        icon: Icon::Named("sliders"),
        title,
        ..ToolPresentation::exact(id, name)
    }
}

fn mode_label(mode: &str) -> &str {
    permission_mode_label(match mode {
        "default" => PermissionMode::Default,
        "acceptEdits" | "accept_edits" => PermissionMode::AcceptEdits,
        "auto" => PermissionMode::Auto,
        "plan" => PermissionMode::Plan,
        "dontAsk" | "dont_ask" => PermissionMode::DontAsk,
        "bypass" => PermissionMode::BypassPermissions,
        other => return other,
    })
}

const fn launch(id: &'static str, name: &'static str) -> ToolPresentation {
    ToolPresentation {
        icon: Icon::Named("branch"),
        title: launch_title,
        body: |call| {
            if call
                .finished
                .is_some_and(|result| result.is_error || result.interrupted)
            {
                return None;
            }
            let input = tool_input(call)?;
            if input["initiation"] != "own_initiative" {
                return row_only(call);
            }
            Some(format!(
                "{}\n{}",
                input["prompt"].as_str()?,
                tt("tools.session.unavailable")
            ))
        },
        ..ToolPresentation::exact(id, name)
    }
}

fn launch_title(call: ToolCall<'_>) -> Option<String> {
    let input = tool_input(call)?;
    let title = input["title"].as_str().unwrap_or_default();
    let initiation = input["initiation"].as_str();
    if initiation == Some("own_initiative") {
        if call.finished.is_some_and(|result| result.is_error) {
            return Some(tt("tools.session.proposalFailed").to_owned());
        }
        return Some(title.to_owned());
    }
    if let Some(result) = call.finished {
        if result.is_error {
            return Some(if result.summary.is_empty() {
                tt("tools.session.startFailed").to_owned()
            } else {
                result.summary.clone()
            });
        }
        let data = tool_result(call)?;
        return session_row(&data, data["session_id"].as_str()?, title);
    }
    (initiation != Some("offer") && call.started.is_some())
        .then(|| format_tt("tools.session.starting", &[&title]))
}

fn session_list(call: ToolCall<'_>) -> Option<String> {
    let data = tool_result(call)?;
    let sessions = data["sessions"].as_array()?;
    if sessions.is_empty() {
        return Some(tt("tools.session.empty").to_owned());
    }
    let rows = sessions
        .iter()
        .map(|row| session_row(row, row["id"].as_str()?, ""))
        .collect::<Option<Vec<_>>>()?;
    Some(rows.join("\n"))
}

fn session_row(row: &Value, id: &str, fallback: &str) -> Option<String> {
    let name = row["name"].as_str().unwrap_or_default();
    let title = [
        row["title"].as_str().unwrap_or_default(),
        fallback,
        name,
        id,
    ]
    .into_iter()
    .find(|value| !value.is_empty())?;
    let mut text = title.to_owned();
    if !name.is_empty() && title != name {
        text.push_str(" · ");
        text.push_str(name);
    }
    if let Some(state) = row["state"].as_str().filter(|state| !state.is_empty()) {
        text.push_str(" · ");
        text.push_str(&state.replace('_', " "));
    }
    Some(text)
}
