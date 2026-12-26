//! File read cards and optional navigation to the requested line.

use harness_locales::format_tt;
use harness_workspace::{
    Action, FileTarget, Icon, ToolCall, ToolPresentation, row_only, summary, tool_label,
    tool_label_with, tool_result, with_summary,
};

/// Single-file reads share navigation and grouping. A batch has no unique destination.
pub const TOOLS: &[ToolPresentation] = &[
    ToolPresentation {
        title: read,
        body: row_only,
        ..single("files.read", "Read")
    },
    ToolPresentation {
        title: |call| Some(with_summary(call, tool_label(call, &["file_path"])?)),
        ..single("files.document-read", "DocumentRead")
    },
    ToolPresentation {
        icon: Icon::File,
        title: batch,
        ..ToolPresentation::exact("files.multi-read", "MultiRead")
    },
];

const fn single(id: &'static str, name: &'static str) -> ToolPresentation {
    const ACTIONS: &[Action] = &[Action::open_file(open_file)];
    ToolPresentation {
        icon: Icon::File,
        group: |_| Some("files.read".into()),
        actions: ACTIONS,
        ..ToolPresentation::exact(id, name)
    }
}

fn batch(call: ToolCall<'_>) -> Option<String> {
    let label = tool_label_with(call, |input| FileTarget::list(&input["file_paths"]))?;
    Some(with_summary(call, label))
}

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
