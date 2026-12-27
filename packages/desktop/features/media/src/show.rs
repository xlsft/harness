use harness_locales::{format_tt, tt};
use harness_workspace::{
    Action, FileTarget, Icon, ToolCall, ToolPresentation, input_text, row_only, tool_input,
    tool_label_with, tool_result,
};
use serde_json::Value;

pub(super) const SHOW: ToolPresentation = ToolPresentation {
    icon: Icon::Dynamic(|call| match input_text(call, "target").as_deref() {
        Some("diff") => Icon::Diff,
        Some("url") => Icon::Named("globe"),
        _ => Icon::File,
    }),
    title,
    body: row_only,
    actions: &[Action::open_file(destination)],
    ..ToolPresentation::exact("media.show", "Show")
};

fn title(call: ToolCall<'_>) -> Option<String> {
    let mut label = tool_label_with(call, target)?;
    if let Some(result) = tool_result(call) {
        let pane = match result["target"].as_str() {
            _ if result["shown"] == false => tt("tools.show.unavailable"),
            Some("file") => tt("pane.files.title"),
            Some("diff") => tt("pane.changes.title"),
            Some("url") => tt("pane.browser.title"),
            _ => return Some(label),
        };
        label.push_str(" · ");
        label.push_str(pane);
    }
    Some(label)
}

fn target(input: &Value) -> Option<String> {
    match input["target"].as_str()? {
        "file" => {
            let file = FileTarget::new(input["path"].as_str()?, input["line"].as_u64())?;
            let Some(start) = file.line else {
                return Some(file.path);
            };
            let mut label = format!("{}:{start}", file.path);
            if let Some(end) = input["end_line"]
                .as_u64()
                .filter(|end| *end > u64::from(start))
            {
                label.push_str(&format!("-{end}"));
            }
            Some(label)
        }
        "diff" => match input["path"].as_str().filter(|path| !path.is_empty()) {
            Some(path) => Some(format_tt("tools.show.namedDiff", &[&path])),
            None => Some(tt("tools.show.diff").into()),
        },
        "url" => {
            let url = input["url"].as_str()?;
            let (scheme, host) = url.split_once("://")?;
            ((scheme.eq_ignore_ascii_case("http") || scheme.eq_ignore_ascii_case("https"))
                && !host.is_empty()
                && !host.starts_with('/'))
            .then(|| url.to_owned())
        }
        _ => None,
    }
}

// Use the Go client's resolved path and validated line rather than the requested path.
fn destination(call: ToolCall<'_>) -> Option<FileTarget> {
    let result = tool_result(call)?;
    let input = tool_input(call)?;
    if result["target"] != input["target"]
        || !matches!(result["target"].as_str(), Some("file" | "diff"))
    {
        return None;
    }
    FileTarget::new(result["path"].as_str()?, result["line"].as_u64())
}
