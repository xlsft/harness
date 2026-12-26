//! Grep cards group adjacent numbered matches while preserving the agent's result order.

use harness_locales::{format_tt, tt};
use harness_workspace::{
    Icon, Matcher, ToolCall, ToolPresentation, content, input_json, result_json,
};
use serde_json::Value;

/// Register the agent's Grep search without requiring a file viewer.
pub const TOOLS: &[ToolPresentation] = &[ToolPresentation {
    id: "files.grep",
    matches: Matcher::Exact("Grep"),
    icon: Icon::File,
    title,
    warning: None,
    group: |_| Some("files.grep".into()),
    body,
    actions: &[],
}];

fn title(call: ToolCall<'_>) -> Option<String> {
    let input: Value = serde_json::from_str(input_json(call)?).ok()?;
    let pattern = input["pattern"]
        .as_str()
        .filter(|value| !value.is_empty())?;
    let mut label = format!(r#"Grep "{pattern}""#);
    if let Some(path) = input["path"].as_str().filter(|path| !path.is_empty()) {
        label.push(' ');
        label.push_str(&format_tt("in {0}", &[&path]));
    }
    if let Some(result) = call
        .finished
        .filter(|result| !result.is_error && !result.interrupted && !result.summary.is_empty())
    {
        label.push_str(" · ");
        label.push_str(&result.summary);
    }
    Some(label)
}

fn body(call: ToolCall<'_>) -> Option<String> {
    let finish = call.finished?;
    if finish.is_error || finish.interrupted {
        return None;
    }
    let result: Value = serde_json::from_str(result_json(call)?).ok()?;
    if !result.is_object() {
        return None;
    }
    if result["total"].as_u64() == Some(0) {
        return Some(tt("Nothing found").into());
    }

    // The Go client sends match text in content blocks. Legacy cards also
    // accept the text directly in the structured result.
    let text = result["content"]
        .as_str()
        .map(str::to_owned)
        .or_else(|| content(call));
    match result["mode"].as_str() {
        Some("files_with_matches") if text.is_none() => {
            let paths = result["filenames"]
                .as_array()?
                .iter()
                .map(Value::as_str)
                .collect::<Option<Vec<_>>>()?;
            Some(paths.join("\n"))
        }
        Some("count" | "files_with_matches") => text,
        Some("content") | None => {
            let text = text?;
            if matches!(text.trim(), "No matches found" | "No files found") {
                return Some(tt("Nothing found").into());
            }
            let input: Value = serde_json::from_str(input_json(call)?).ok()?;
            if input["-n"].as_bool() == Some(false) {
                return Some(text);
            }
            Some(group_matches(&text))
        }
        _ => None,
    }
}

fn group_matches(text: &str) -> String {
    let mut body = String::new();
    let mut previous = None;
    for line in text.lines() {
        if !body.is_empty() {
            body.push('\n');
        }
        let Some((path, number, source)) = numbered_match(line) else {
            body.push_str(line);
            previous = None;
            continue;
        };
        if previous != Some(path) {
            body.push_str(path);
            body.push('\n');
            previous = Some(path);
        }
        body.push_str("  ");
        body.push_str(number);
        body.push_str("  ");
        body.push_str(source);
    }
    body
}

fn numbered_match(line: &str) -> Option<(&str, &str, &str)> {
    // A path can contain colons, for example a Windows drive prefix.
    line.match_indices(':').find_map(|(index, _)| {
        let (number, source) = line[index + 1..].split_once(':')?;
        (index > 0 && !number.is_empty() && number.bytes().all(|byte| byte.is_ascii_digit()))
            .then_some((&line[..index], number, source))
    })
}
