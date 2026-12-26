use harness_locales::{format_tt, tt};
use harness_workspace::{ToolCall, tool_label_with, tool_result, with_summary};
use serde_json::Value;

fn target(input: &Value) -> Option<String> {
    let operation = input["operation"].as_str()?;
    if operation == "workspace_symbols" {
        return Some(format_tt(
            "tools.lsp.workspaceSymbols",
            &[&input["query"].as_str()?],
        ));
    }
    let file = input["file_path"].as_str()?.rsplit(['/', '\\']).next()?;
    if operation == "document_symbols" {
        return Some(format_tt("tools.lsp.documentSymbols", &[&file]));
    }
    let line = input["line"].as_u64()?;
    let character = input["character"].as_u64()?;
    let position = format!("{file}:{line}:{character}");
    match operation {
        "definition" => Some(format_tt("tools.lsp.definition", &[&position])),
        "references" => Some(format_tt("tools.lsp.references", &[&position])),
        "hover" => Some(format_tt("tools.lsp.hover", &[&position])),
        _ => None,
    }
}

pub(super) fn title(call: ToolCall<'_>) -> Option<String> {
    let title = tool_label_with(call, target)?;
    let meta = match call.finished {
        Some(end) if end.interrupted => return Some(title),
        Some(end) if end.is_error => tt("tools.lsp.noResponse"),
        _ => match tool_result(call)
            .as_ref()
            .and_then(|value| value["state"].as_str())
        {
            Some("timeout") => tt("tools.lsp.timeout"),
            Some("indexing") => tt("tools.lsp.indexing"),
            _ => return Some(with_summary(call, title)),
        },
    };
    Some(format!("{title} · {meta}"))
}
