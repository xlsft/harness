//! File search results.

mod grep;

use harness_workspace::{Icon, ToolPresentation, search_group};

/// Register the independent search tools without requiring a file viewer.
pub const TOOLS: &[ToolPresentation] = &[ToolPresentation {
    icon: Icon::Named("search"),
    title: grep::title,
    group: search_group,
    body: grep::body,
    ..ToolPresentation::exact("files.grep", "Grep")
}];
