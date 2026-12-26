//! Render the agent's structured edit result without reading the current file.

use std::fmt::Write;

use harness_workspace::{Icon, Matcher, ToolCall, ToolPresentation, input_json, result_json};
use serde_json::Value;

/// Present successful Edit calls as a unified patch in the transcript.
pub const TOOLS: &[ToolPresentation] = &[ToolPresentation {
    id: "files.edit",
    matches: Matcher::Exact("Edit"),
    icon: Icon::Diff,
    title,
    warning: None,
    group: |_| None,
    body: diff,
    actions: &[],
}];

fn title(call: ToolCall<'_>) -> Option<String> {
    if let Some(start) = call.started.filter(|start| !start.summary.is_empty()) {
        return Some(start.summary.clone());
    }
    let input: Value = serde_json::from_str(input_json(call)?).ok()?;
    let path = input["file_path"].as_str()?;
    (!path.trim().is_empty() && !path.chars().any(char::is_control)).then(|| format!("Edit {path}"))
}

fn diff(call: ToolCall<'_>) -> Option<String> {
    let result = call.finished?;
    if result.is_error || result.interrupted {
        return None;
    }
    let result: Value = serde_json::from_str(result_json(call)?).ok()?;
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
