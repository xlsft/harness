//! Directory operations are transcript entries. Replaying them never opens a local path.

use harness_locales::format_tt;
use harness_workspace::{
    Icon, ToolCall, ToolPresentation, row_only, search_group, tool_summary, tool_summary_with,
};

const FOLDER: Icon = Icon::Named("folder");

/// Register directory, editor and file discovery calls without depending on a file provider.
pub const TOOLS: &[ToolPresentation] = &[
    ToolPresentation {
        icon: FOLDER,
        title: |call| {
            tool_summary_with(call, |input| {
                Some(format_tt(
                    "tools.directory.change",
                    &[&input["path"].as_str()?],
                ))
            })
        },
        body: row_only,
        ..ToolPresentation::exact("directories.change", "ChangeDirectory")
    },
    ToolPresentation {
        icon: FOLDER,
        title: |call| {
            tool_summary_with(call, |input| {
                Some(format_tt(
                    "tools.directory.requestAccess",
                    &[&input["path"].as_str()?],
                ))
            })
        },
        body: row_only,
        ..ToolPresentation::exact("directories.request", "RequestDirectory")
    },
    ToolPresentation {
        icon: FOLDER,
        title: |call| tool_summary(call, &["path"]),
        ..ToolPresentation::exact("directories.reveal", "RevealPath")
    },
    ToolPresentation {
        icon: Icon::File,
        title: editor,
        ..ToolPresentation::exact("directories.editor", "OpenInEditor")
    },
    ToolPresentation {
        icon: FOLDER,
        title: |call| tool_summary(call, &[]),
        group: search_group,
        body: row_only,
        ..ToolPresentation::exact("directories.list", "LS")
    },
    ToolPresentation {
        icon: FOLDER,
        title: |call| tool_summary(call, &["pattern"]),
        group: search_group,
        body: row_only,
        ..ToolPresentation::exact("directories.glob", "Glob")
    },
];

fn editor(call: ToolCall<'_>) -> Option<String> {
    tool_summary_with(call, |input| {
        let path = input["path"].as_str()?.trim();
        if path.is_empty() {
            return None;
        }
        Some(match input["line"].as_u64().filter(|line| *line > 0) {
            Some(line) => format!("{path}:{line}"),
            None => path.into(),
        })
    })
}
