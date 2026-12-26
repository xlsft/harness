//! File read cards and optional navigation to the requested line.

use harness_workspace::{
    Action, FileTarget, Icon, Matcher, ToolCall, ToolPresentation, input_json,
};
use serde_json::Value;

/// Register Read independently of the file viewer or editor provider.
pub const TOOLS: &[ToolPresentation] = &[ToolPresentation {
    id: "files.read",
    matches: Matcher::Exact("Read"),
    icon: Icon::File,
    title,
    warning: None,
    group: |_| Some("files.read".into()),
    body: |_| None,
    actions: &[Action::open_file(open_file)],
}];

fn title(call: ToolCall<'_>) -> Option<String> {
    let mut label = match call.started.filter(|start| !start.summary.is_empty()) {
        Some(start) => start.summary.clone(),
        None => format!("Read {}", target(call)?.path),
    };
    if let Some(result) = call.finished
        && !result.is_error
        && !result.interrupted
        && !result.summary.is_empty()
        && result.summary != label
    {
        label.push_str(" · ");
        label.push_str(
            result
                .summary
                .strip_prefix("Read ")
                .unwrap_or(&result.summary),
        );
    }
    Some(label)
}

fn target(call: ToolCall<'_>) -> Option<FileTarget> {
    let input: Value = serde_json::from_str(input_json(call)?).ok()?;
    let path = input["file_path"].as_str()?;
    if path.trim().is_empty() || path.chars().any(char::is_control) {
        return None;
    }
    let line = input["offset"]
        .as_u64()
        .and_then(|line| u32::try_from(line).ok())
        .filter(|line| *line > 0);
    Some(FileTarget {
        path: path.into(),
        line,
    })
}

fn open_file(call: ToolCall<'_>) -> Option<FileTarget> {
    let result = call.finished?;
    if result.is_error || result.interrupted {
        return None;
    }
    target(call)
}
