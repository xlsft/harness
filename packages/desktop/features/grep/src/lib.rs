//! Search, language-server queries and code review results.

mod findings;
mod grep;
mod lsp;

use harness_workspace::{Icon, ToolPresentation, search_group};

/// Register the independent search tools without requiring a file viewer.
pub const TOOLS: &[ToolPresentation] = &[
    ToolPresentation {
        icon: Icon::Named("search"),
        title: grep::title,
        group: search_group,
        body: grep::body,
        ..ToolPresentation::exact("files.grep", "Grep")
    },
    ToolPresentation {
        icon: Icon::Named("search"),
        title: lsp::title,
        ..ToolPresentation::exact("files.lsp", "LSP")
    },
    ToolPresentation {
        icon: Icon::Named("search"),
        title: findings::title,
        body: findings::body,
        ..ToolPresentation::exact("review.findings", "ReportFindings")
    },
];
