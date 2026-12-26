//! Reconstruct a file from its edit history when no disk snapshot is available.

use git2::{DiffOptions, Patch};
use harness_wire::harness::agent::v1::FileDiffHunk;
use harness_workspace::{ToolCall, tool_input, tool_name, tool_result};
use serde_json::Value;

const MAX_REPLAY_BYTES: usize = 1024 * 1024;

fn replace(text: String, edit: &Value) -> Option<String> {
    let old = edit["old_string"].as_str()?;
    let new = edit["new_string"].as_str()?;
    let all = edit["replace_all"].as_bool().unwrap_or(false);
    if old.is_empty() {
        return text.is_empty().then(|| new.to_owned());
    }
    let count = if all {
        text.matches(old).count()
    } else {
        usize::from(text.contains(old))
    };
    if count == 0 {
        return None;
    }
    // Repeated replacements can expand otherwise small inputs far beyond the inline budget.
    let size = text.len() - count * old.len() + count.checked_mul(new.len())?;
    (size <= MAX_REPLAY_BYTES).then(|| text.replacen(old, new, count))
}

fn apply(call: ToolCall<'_>, text: String) -> Option<String> {
    let input = tool_input(call)?;
    match tool_name(call) {
        "Write" => Some(input["content"].as_str()?.to_owned()),
        "Edit" => replace(text, &input),
        "MultiEdit" => input["edits"].as_array()?.iter().try_fold(text, replace),
        _ => None,
    }
}

/// Return no hunks for a complete revert, or no result when the recorded edits cannot be replayed.
pub(super) fn net_patch(calls: &[ToolCall<'_>]) -> Option<Vec<FileDiffHunk>> {
    let mut calls = calls.iter().copied();
    let first = calls.next()?;
    let result = tool_result(first)?;
    let path = super::path(first, &result)?;
    let before = match result.get("originalFile")? {
        Value::Null => "",
        Value::String(text) => text.as_str(),
        _ => return None,
    };
    let mut after = apply(first, before.to_owned())?;
    for call in calls {
        let result = tool_result(call)?;
        if super::path(call, &result)? != path {
            return None;
        }
        // The user may have modified the file between agent calls.
        if let Some(text) = result["originalFile"].as_str() {
            after = text.to_owned();
        }
        after = apply(call, after)?;
    }
    if before == after {
        return Some(Vec::new());
    }
    let mut options = DiffOptions::new();
    options.context_lines(3).force_text(true);
    let patch = Patch::from_buffers(
        before.as_bytes(),
        None,
        after.as_bytes(),
        None,
        Some(&mut options),
    )
    .ok()?;
    let mut hunks = Vec::new();
    for index in 0..patch.num_hunks() {
        let (hunk, count) = patch.hunk(index).ok()?;
        let mut lines = Vec::with_capacity(count);
        for i in 0..count {
            let line = patch.line_in_hunk(index, i).ok()?;
            if !matches!(line.origin(), ' ' | '-' | '+') {
                continue;
            }
            let content = std::str::from_utf8(line.content()).ok()?;
            lines.push(format!(
                "{}{}",
                line.origin(),
                content.strip_suffix('\n').unwrap_or(content)
            ));
        }
        hunks.push(FileDiffHunk {
            old_start: hunk.old_start().try_into().ok()?,
            old_lines: hunk.old_lines().try_into().ok()?,
            new_start: hunk.new_start().try_into().ok()?,
            new_lines: hunk.new_lines().try_into().ok()?,
            lines,
            ..Default::default()
        });
    }
    (!hunks.is_empty()).then_some(hunks)
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{ToolCallFinished, ToolCallStarted};
    use harness_workspace::Registry;
    use serde_json::json;

    fn review(steps: &[(&str, Value, Value)]) -> Option<Vec<FileDiffHunk>> {
        let records: Vec<_> = steps
            .iter()
            .map(|(name, input, result)| {
                (
                    ToolCallStarted {
                        name: (*name).into(),
                        input_json: input.to_string(),
                        ..Default::default()
                    },
                    ToolCallFinished {
                        structured_result_json: result.to_string(),
                        ..Default::default()
                    },
                )
            })
            .collect();
        let calls: Vec<_> = records
            .iter()
            .map(|(start, end)| ToolCall {
                started: Some(start),
                finished: Some(end),
                ..Default::default()
            })
            .collect();
        Registry::new(&[crate::TOOLS]).unwrap().net_patch(&calls)
    }

    #[test]
    fn recorded_snapshots_override_replayed_edits_and_preserve_literal_text() {
        let hunks = review(&[
            (
                "Write",
                json!({"file_path":"a","content":"temporary"}),
                json!({"originalFile":"original"}),
            ),
            (
                "MultiEdit",
                json!({"file_path":"a","edits":[
                    {"old_string":"yes","new_string":"$1","replace_all":true},
                    {"old_string":"$1","new_string":"done"}
                ]}),
                json!({"originalFile":"yes yes"}),
            ),
        ])
        .unwrap();
        assert_eq!(hunks.len(), 1);
        assert_eq!(hunks[0].lines, ["-original", "+done $1"]);
    }

    #[test]
    fn fully_reverted_file_is_distinct_from_unavailable_replay() {
        let write = (
            "Write",
            json!({"file_path":"a","content":"after"}),
            json!({"originalFile":"before"}),
        );
        let undo = (
            "Edit",
            json!({"file_path":"a","old_string":"after","new_string":"before"}),
            json!({}),
        );
        assert_eq!(review(&[write.clone(), undo]), Some(Vec::new()));
        assert_eq!(
            review(&[
                write.clone(),
                (
                    "Edit",
                    json!({"file_path":"a","old_string":"missing","new_string":"next"}),
                    json!({})
                )
            ]),
            None
        );
        assert_eq!(
            review(&[
                write,
                ("Write", json!({"file_path":"b","content":"new"}), json!({}))
            ]),
            None
        );
        assert_eq!(
            review(&[("Write", json!({"file_path":"a","content":"new"}), json!({}))]),
            None
        );
    }

    #[test]
    fn new_files_use_empty_baselines_and_excessive_expansion_is_rejected() {
        let hunks = review(&[(
            "Write",
            json!({"file_path":"a","content":"new\n"}),
            json!({"originalFile":null}),
        )])
        .unwrap();
        assert_eq!(hunks[0].lines, ["+new"]);
        assert_eq!(
            replace(
                "x".repeat(2048),
                &json!({"old_string":"x","new_string":"y".repeat(1024),"replace_all":true})
            ),
            None
        );
    }
}
