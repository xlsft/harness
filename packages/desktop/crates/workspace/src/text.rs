use crate::ToolCall;
use harness_wire::harness::llm::v1::content_block::Block;

const TOOL_JSON_BYTES: usize = 1024 * 1024;
const TOOL_TITLE_CHARS: usize = 256;
const TOOL_BODY_CHARS: usize = 16_384;

/// Return the bounded input for feature-specific parsing, including replay-only references.
pub fn input_json(call: ToolCall<'_>) -> Option<&str> {
    call.started
        .map(|start| start.input_json.as_str())
        .filter(|input| !input.is_empty())
        .or_else(|| {
            call.reference
                .map(|reference| reference.input_json.as_str())
        })
        .filter(|input| !input.is_empty() && input.len() <= TOOL_JSON_BYTES)
}

/// Return the structured result only if suitable for inline parsing.
pub fn result_json(call: ToolCall<'_>) -> Option<&str> {
    let result = &call.finished?.structured_result_json;
    (!result.is_empty() && result.len() <= TOOL_JSON_BYTES).then_some(result)
}

fn bounded(mut chars: impl Iterator<Item = char>, limit: usize) -> String {
    let mut text: String = chars.by_ref().take(limit).collect();
    if chars.next().is_some() {
        text.pop();
        text.push('…');
    }
    text
}

/// Join plain text blocks without copying large, binary or hidden reasoning payloads.
pub fn content(call: ToolCall<'_>) -> Option<String> {
    let mut blocks =
        call.finished?
            .content
            .iter()
            .filter_map(|item| match item.block.as_ref()? {
                Block::Text(block) if !block.text.is_empty() => Some(block.text.as_str()),
                _ => None,
            });
    let first = blocks.next()?;
    let rest = blocks.flat_map(|text| std::iter::once('\n').chain(text.chars()));
    Some(bounded(first.chars().chain(rest), TOOL_BODY_CHARS))
}

pub(crate) fn title(
    call: ToolCall<'_>,
    name: &str,
    custom: impl FnOnce() -> Option<String>,
) -> String {
    if let Some(title) = call.title.filter(|title| !title.title.is_empty()) {
        return bounded(title.title.chars(), TOOL_TITLE_CHARS);
    }
    if let Some(title) = custom().filter(|text| !text.is_empty()) {
        return bounded(title.chars(), TOOL_TITLE_CHARS);
    }
    let summary = [
        call.finished.map(|end| end.summary.as_str()),
        call.started.map(|start| start.summary.as_str()),
        Some(name),
    ]
    .into_iter()
    .flatten()
    .find(|text| !text.is_empty())
    .unwrap_or("?");
    bounded(summary.chars(), TOOL_TITLE_CHARS)
}

pub(crate) fn body(call: ToolCall<'_>, custom: Option<String>) -> Option<String> {
    match custom {
        Some(text) if text.is_empty() => None,
        Some(text) => Some(bounded(text.chars(), TOOL_BODY_CHARS)),
        None => content(call),
    }
}
