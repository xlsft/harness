//! Present file and notebook changes without reading the current file.

use std::fmt::Write;

use harness_locales::tt;
use harness_workspace::{FileTarget, Icon, ToolCall, ToolPresentation, tool_input, tool_result};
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

fn diff(call: ToolCall<'_>) -> Option<String> {
    let result = tool_result(call)?;
    let mut patch = String::new();
    for hunk in result["structuredPatch"].as_array()? {
        let old_lines = hunk["oldLines"].as_u64()?;
        let new_lines = hunk["newLines"].as_u64()?;
        writeln!(
            patch,
            "@@ -{},{old_lines} +{},{new_lines} @@",
            hunk["oldStart"].as_u64()?,
            hunk["newStart"].as_u64()?,
        )
        .ok()?;
        let lines = hunk["lines"].as_array()?;
        if lines.is_empty() {
            return None;
        }
        let mut old = 0;
        let mut new = 0;
        for line in lines {
            let line = line.as_str()?;
            if line.contains('\n') {
                return None;
            }
            match line.as_bytes().first()? {
                b'-' => old += 1,
                b'+' => new += 1,
                b' ' => {
                    old += 1;
                    new += 1;
                }
                _ => return None,
            }
            writeln!(patch, "{line}").ok()?;
        }
        if old != old_lines || new != new_lines {
            return None;
        }
    }
    (!patch.is_empty()).then_some(patch)
}
