use harness_locales::{format_tt, tt};
use harness_workspace::{ToolCall, content, tool_input, tool_result, with_summary};
use serde_json::Value;

pub(super) fn title(call: ToolCall<'_>) -> Option<String> {
    let input = tool_input(call)?;
    let pattern = input["pattern"]
        .as_str()
        .filter(|value| !value.is_empty())?;
    let mut label = format!(r#"Grep "{pattern}""#);
    if let Some(path) = input["path"].as_str().filter(|path| !path.is_empty()) {
        label.push(' ');
        label.push_str(&format_tt("tools.grep.scope", &[&path]));
    }
    Some(with_summary(call, label))
}

pub(super) fn body(call: ToolCall<'_>) -> Option<String> {
    let finish = call.finished?;
    if finish.is_error || finish.interrupted {
        return None;
    }
    let result = tool_result(call).unwrap_or_default();
    if result["total"].as_u64() == Some(0) {
        return Some(tt("common.search.empty").into());
    }

    // The Go client sends match text in content blocks. Legacy cards also
    // accept the text directly in the structured result.
    let text = result["content"]
        .as_str()
        .filter(|text| !text.trim().is_empty())
        .map(str::to_owned)
        .or_else(|| content(call));
    if let Some(text) = &text
        && ["No matches found", "No files found"]
            .iter()
            .any(|empty| text.trim().eq_ignore_ascii_case(empty))
    {
        return Some(tt("common.search.empty").into());
    }
    match result["mode"].as_str() {
        Some("files_with_matches") if text.is_none() => {
            let paths = result["filenames"]
                .as_array()?
                .iter()
                .map(Value::as_str)
                .collect::<Option<Vec<_>>>()?;
            if paths.is_empty() {
                return Some(tt("common.search.empty").into());
            }
            Some(paths.join("\n"))
        }
        Some("count" | "files_with_matches") => text,
        Some("content") | None => {
            let text = text?;
            let input = tool_input(call)?;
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
