//! File read cards and optional navigation to the requested line.

use harness_locales::format_tt;
use harness_workspace::{
    Action, FileTarget, Icon, ToolCall, ToolPresentation, row_only, summary, tool_label,
    tool_result, with_summary,
};

/// Register Read independently of the file viewer or editor provider.
pub const TOOLS: &[ToolPresentation] = &[ToolPresentation {
    icon: Icon::File,
    title: read,
    group: |_| Some("files.read".into()),
    body: row_only,
    actions: &[Action::open_file(open_file)],
    ..ToolPresentation::exact("files.read", "Read")
}];

fn read(call: ToolCall<'_>) -> Option<String> {
    let label = summary(call).or_else(|| tool_label(call, &["file_path"]))?;
    if let Some(result) = tool_result(call)
        && let Some(count) = result["file"]["numLines"].as_u64().filter(|n| *n > 0)
    {
        return Some(format!("{label} · {}", format_tt("{0} lines", &[&count])));
    }
    if let Some(result) = call.finished
        && !result.is_error
        && !result.interrupted
        && result.summary != label
        && let Some(meta) = result.summary.strip_prefix("Read ")
    {
        return Some(format!("{label} · {meta}"));
    }
    Some(with_summary(call, label))
}

fn open_file(call: ToolCall<'_>) -> Option<FileTarget> {
    let result = call.finished?;
    if result.is_error || result.interrupted {
        return None;
    }
    FileTarget::from_input(call)
}
