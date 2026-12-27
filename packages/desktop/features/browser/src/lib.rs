//! Browser and preview tool presentations for native transcripts.

use harness_workspace::{Icon, ToolCall, ToolPresentation, tool_label, tool_name};

/// Register browser steps and preview controls without any navigation side effects.
pub const TOOLS: &[ToolPresentation] = &[
    ToolPresentation {
        icon: Icon::Named("globe"),
        title: browser_title,
        group: |call| step_fields(tool_name(call)).map(|_| "browser.steps".into()),
        ..ToolPresentation::prefix("browser.steps", "Browser")
    },
    ToolPresentation {
        icon: Icon::Named("globe"),
        title: |call| tool_label(call, &["name", "url"]),
        ..ToolPresentation::exact("preview.start", "PreviewStart")
    },
    preview("preview.stop", "PreviewStop"),
    preview("preview.logs", "PreviewLogs"),
    ToolPresentation {
        icon: Icon::Terminal,
        title: |call| tool_label(call, &[]),
        ..ToolPresentation::exact("preview.list", "PreviewList")
    },
];

const fn preview(id: &'static str, name: &'static str) -> ToolPresentation {
    ToolPresentation {
        icon: Icon::Terminal,
        title: |call| tool_label(call, &["server_id"]),
        ..ToolPresentation::exact(id, name)
    }
}

fn step_fields(name: &str) -> Option<&'static [&'static str]> {
    match name {
        "BrowserNavigate" => Some(&["url", "action"]),
        "BrowserClick" | "BrowserType" | "BrowserScroll" => Some(&["ref", "direction"]),
        "BrowserKey" => Some(&["keys"]),
        "BrowserEval" => Some(&["expression"]),
        "BrowserSnapshot" | "BrowserScreenshot" | "BrowserTabs" | "BrowserConsole"
        | "BrowserNetwork" | "BrowserWait" => Some(&[]),
        _ => None,
    }
}

fn browser_title(call: ToolCall<'_>) -> Option<String> {
    let name = tool_name(call);
    let mut label = tool_label(call, step_fields(name).unwrap_or_default())?;
    if name == "BrowserEval"
        && let Some(end) = label.find(['\r', '\n'])
    {
        label.truncate(end);
    }
    Some(label)
}
