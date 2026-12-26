//! Present file and notebook changes without reading the current file.

mod net;

use std::fmt::Write;

use harness_locales::tt;
use harness_wire::harness::agent::v1::{FileDiff, FileDiffHunk, FileDiffSource, FileDiffStatus};
use harness_workspace::{
    FileTarget, Icon, ToolCall, ToolPresentation, tool_input, tool_name, tool_result,
};
use serde_json::Value;

/// Register tools that return one file patch, plus notebook execution with plain output.
pub const TOOLS: &[ToolPresentation] = &[
    edit("files.edit", "Edit"),
    ToolPresentation {
        title: |call| file_title(call, tt("tools.edit.write")),
        ..edit("files.write", "Write")
    },
    edit("files.multi-edit", "MultiEdit"),
    edit("files.document-edit", "DocumentEdit"),
    ToolPresentation {
        title: notebook_edit,
        ..edit("files.notebook-edit", "NotebookEdit")
    },
    ToolPresentation {
        icon: Icon::Named("play"),
        title: |call| {
            Some(format!(
                "NotebookRun {}",
                notebook_path(&tool_input(call)?)?
            ))
        },
        ..ToolPresentation::exact("files.notebook-run", "NotebookRun")
    },
];

const fn edit(id: &'static str, name: &'static str) -> ToolPresentation {
    ToolPresentation {
        icon: Icon::Diff,
        title: |call| file_title(call, tt("common.action.edit")),
        group: |_| Some("files.edit".into()),
        body: diff,
        patch: Some(file_diff),
        net_patch: Some(net::net_patch),
        ..ToolPresentation::exact(id, name)
    }
}

fn file_title(call: ToolCall<'_>, verb: &str) -> Option<String> {
    Some(format!("{verb} {}", FileTarget::from_input(call)?.path))
}

fn notebook_path(input: &Value) -> Option<String> {
    Some(FileTarget::new(input["notebook_path"].as_str()?, None)?.path)
}

fn notebook_edit(call: ToolCall<'_>) -> Option<String> {
    let input = tool_input(call)?;
    let mut label = format!("{} {} · ", tt("common.action.edit"), notebook_path(&input)?);
    let result = tool_result(call).unwrap_or_default();
    let mode = result["editMode"]
        .as_str()
        .or_else(|| input["edit_mode"].as_str());
    label.push_str(match mode {
        Some("insert") => tt("tools.notebook.insertCell"),
        Some("delete") => tt("tools.notebook.deleteCell"),
        _ => tt("tools.notebook.replaceCell"),
    });
    if let Some(cell) = [
        &result["cellId"],
        &result["cellIndex"],
        &input["cell_id"],
        &input["cell_index"],
    ]
    .into_iter()
    .find_map(|value| match value {
        Value::String(id) if !id.is_empty() => Some(id.clone()),
        Value::Number(index) if index.is_u64() => Some(index.to_string()),
        _ => None,
    }) {
        label.push(' ');
        label.push_str(&cell);
    }
    Some(label)
}

fn path(call: ToolCall<'_>, result: &Value) -> Option<String> {
    result["filePath"]
        .as_str()
        .and_then(|path| FileTarget::new(path, None))
        .or_else(|| {
            FileTarget::from_key(
                call,
                if tool_name(call) == "NotebookEdit" {
                    "notebook_path"
                } else {
                    "file_path"
                },
            )
        })
        .map(|file| file.path)
}

fn file_diff(call: ToolCall<'_>) -> Option<FileDiff> {
    let result = tool_result(call)?;
    let path = path(call, &result)?;
    let mut file = FileDiff {
        display_path: path.clone(),
        path,
        status: FileDiffStatus::Modified.into(),
        source: FileDiffSource::History.into(),
        ..Default::default()
    };
    for hunk in result["structuredPatch"].as_array()? {
        let number = |field: &str| i32::try_from(hunk[field].as_u64()?).ok();
        let mut patch = FileDiffHunk {
            old_start: number("oldStart")?,
            old_lines: number("oldLines")?,
            new_start: number("newStart")?,
            new_lines: number("newLines")?,
            header: hunk["header"].as_str().unwrap_or_default().into(),
            lines: Vec::new(),
        };
        if patch.header.contains('\n') {
            return None;
        }
        let mut old = 0;
        let mut new = 0;
        for line in hunk["lines"].as_array()? {
            let line = line.as_str()?;
            if line.contains('\n') {
                return None;
            }
            match line.as_bytes().first()? {
                b'-' => {
                    old += 1;
                    file.deletions += 1;
                }
                b'+' => {
                    new += 1;
                    file.additions += 1;
                }
                b' ' => {
                    old += 1;
                    new += 1;
                }
                _ => return None,
            }
            patch.lines.push(line.to_owned());
        }
        if patch.lines.is_empty() || old != patch.old_lines || new != patch.new_lines {
            return None;
        }
        file.hunks.push(patch);
    }
    if matches!(result.get("originalFile"), Some(Value::Null))
        || (tool_name(call) == "Write"
            && !result["originalFile"].is_string()
            && file.deletions == 0)
    {
        file.status = FileDiffStatus::Added.into();
        file.source = FileDiffSource::NewFile.into();
    }
    (!file.hunks.is_empty()).then_some(file)
}

fn diff(call: ToolCall<'_>) -> Option<String> {
    let mut patch = String::new();
    for hunk in file_diff(call)?.hunks {
        writeln!(
            patch,
            "@@ -{},{} +{},{} @@{}{}",
            hunk.old_start,
            hunk.old_lines,
            hunk.new_start,
            hunk.new_lines,
            if hunk.header.is_empty() { "" } else { " " },
            hunk.header
        )
        .ok()?;
        for line in hunk.lines {
            writeln!(patch, "{line}").ok()?;
        }
    }
    Some(patch)
}
