use harness_locales::{format_tt, tt};
use harness_workspace::{ToolCall, tool_result};
use serde_json::Value;

pub(super) fn title(call: ToolCall<'_>) -> Option<String> {
    let result = tool_result(call)?;
    let findings = result["findings"].as_array()?;
    let mut label = if findings.is_empty() {
        tt("tools.findings.empty").to_owned()
    } else {
        let open = findings
            .iter()
            .filter(|item| item["outcome"] == "open")
            .count();
        format_tt("tools.findings.summary", &[&findings.len(), &open])
    };
    if let Some(level) = result["level"].as_str().filter(|level| !level.is_empty()) {
        label.push_str(" · ");
        label.push_str(&format_tt("tools.findings.reviewLevel", &[&level]));
    }
    Some(label)
}

fn finding(item: &Value) -> Option<String> {
    let file = item["file"].as_str()?;
    let location = match item["line"].as_u64() {
        Some(line) if line > 0 => format!("{file}:{line}"),
        _ => file.to_owned(),
    };
    let summary = item["summary"].as_str()?;
    let headline = item["short_summary"]
        .as_str()
        .filter(|s| !s.is_empty())
        .unwrap_or(summary);
    let outcome = match item["outcome"].as_str() {
        Some("fixed") => tt("tools.findings.fixed"),
        Some("wont_fix") => tt("tools.findings.wontFix"),
        Some("deferred") => tt("tools.findings.deferred"),
        _ => "",
    };
    let header = [item["severity"].as_str()?, headline, outcome, &location]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
    let details = [item["category"].as_str(), item["verdict"].as_str()]
        .into_iter()
        .flatten()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
    Some(
        [
            Some(header.as_str()),
            (headline != summary).then_some(summary),
            item["failure_scenario"].as_str(),
            Some(&details),
        ]
        .into_iter()
        .flatten()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("\n"),
    )
}

pub(super) fn body(call: ToolCall<'_>) -> Option<String> {
    let result = tool_result(call)?;
    let findings = result["findings"].as_array()?;
    Some(
        findings
            .iter()
            .map(finding)
            .collect::<Option<Vec<_>>>()?
            .join("\n\n"),
    )
}
