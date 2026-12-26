//! Web lookups share a group while knowledge tools retain their plain text passages.
use harness_locales::tt;
use harness_workspace::{
    Icon, ToolCall, ToolPresentation, input_text, summary, tool_name, tool_result, tool_summary,
    with_summary,
};
use url::{Position, Url};

/// Register search targets, source lists and fetched answers without initiating network requests.
pub const TOOLS: &[ToolPresentation] = &[
    web("web.search", "WebSearch", query),
    web("web.fetch", "WebFetch", |call| tool_summary(call, &["url"])),
    ToolPresentation {
        title: query,
        icon: Icon::Named("page"),
        ..ToolPresentation::exact("knowledge.search", "KnowledgeSearch")
    },
    ToolPresentation {
        title: |call| {
            let document = input_text(call, "document_id")
                .unwrap_or_else(|| tt("tools.knowledge.documents").into());
            Some(with_summary(call, format!("KnowledgeRead {document}")))
        },
        icon: Icon::Named("page"),
        ..ToolPresentation::exact("knowledge.read", "KnowledgeRead")
    },
];

fn query(call: ToolCall<'_>) -> Option<String> {
    let query = input_text(call, "query").or_else(|| summary(call))?;
    Some(with_summary(
        call,
        format!(r#"{} "{query}""#, tool_name(call)),
    ))
}

const fn web(
    id: &'static str,
    name: &'static str,
    title: fn(ToolCall<'_>) -> Option<String>,
) -> ToolPresentation {
    ToolPresentation {
        title,
        body: web_body,
        group: |_| Some("web.lookup".into()),
        icon: Icon::Named("web-search"),
        ..ToolPresentation::exact(id, name)
    }
}

fn web_body(call: ToolCall<'_>) -> Option<String> {
    let result = tool_result(call)?;
    if let Some(results) = result["results"].as_array() {
        let mut body = String::new();
        for item in results {
            let Some(url) = item["url"].as_str().and_then(|url| Url::parse(url).ok()) else {
                continue;
            };
            if !matches!(url.scheme(), "https" | "http") || !url.has_host() {
                continue;
            }
            if !body.is_empty() {
                body.push('\n');
            }
            let title = item["title"].as_str().unwrap_or_default().trim();
            if !title.is_empty() {
                body.push_str(title);
                body.push_str(" · ");
            }
            body.push_str(&url[Position::BeforeHost..Position::AfterPort]);
        }
        if !body.is_empty() {
            return Some(body);
        }
    }
    let answer = result["result"].as_str()?.trim();
    (!answer.is_empty()).then(|| answer.to_owned())
}
