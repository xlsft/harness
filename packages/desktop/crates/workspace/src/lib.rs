//! Typed, renderer-independent contributions to the session workspace.

mod action;
pub mod duration;
mod label;
mod registry;
pub mod review;
pub mod size;
pub mod slash;
pub mod task;
mod text;

pub use action::{Action, Command, Context, FileTarget};
pub use harness_session::ToolCall;
use harness_wire::harness::agent::v1::{FileDiff, FileDiffHunk};
pub use label::{
    input_first, input_text, named_target, permission_mode_label, row_only, search_group, summary,
    tokens, tool_input, tool_label, tool_label_with, tool_result, tool_summary, tool_summary_with,
    with_summary,
};
pub use registry::{Registry, RegistryError, tool_name};
pub use text::{content, input_json, result_json};

/// Match a single tool or a family of tools by its case-sensitive wire name.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Matcher {
    Exact(&'static str),
    Prefix(&'static str),
    Hidden(&'static str),
}

/// Semantic glyph selected by a presentation and drawn by the host.
#[derive(Clone, Copy, Debug)]
pub enum Icon {
    Tool,
    Terminal,
    File,
    Diff,
    Named(&'static str),
    Dynamic(fn(ToolCall<'_>) -> Icon),
}

impl Icon {
    /// Resolve the asset in the shared desktop icon set.
    pub const fn name(self) -> &'static str {
        match self {
            Self::Tool | Self::Dynamic(_) => "box",
            Self::Terminal => "term",
            Self::File => "file",
            Self::Diff => "diff",
            Self::Named(name) => name,
        }
    }
}

impl PartialEq for Icon {
    fn eq(&self, other: &Self) -> bool {
        match (*self, *other) {
            (Self::Dynamic(a), Self::Dynamic(b)) => std::ptr::fn_addr_eq(a, b),
            (Self::Dynamic(_), _) | (_, Self::Dynamic(_)) => false,
            _ => self.name() == other.name(),
        }
    }
}

impl Eq for Icon {}

/// A feature may contribute a timeline row, pin its current state, or clear it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Placement {
    Inline,
    Pinned,
    Remove,
}

/// A feature's static declaration. Absent titles and bodies use the plain transcript.
#[derive(Clone, Copy, Debug)]
pub struct ToolPresentation {
    pub id: &'static str,
    pub matches: Matcher,
    pub icon: Icon,
    pub title: fn(ToolCall<'_>) -> Option<String>,
    /// Return a localized notice that stays visible when the body or group is folded.
    pub warning: Option<fn(ToolCall<'_>) -> Option<String>>,
    pub group: fn(ToolCall<'_>) -> Option<String>,
    pub body: fn(ToolCall<'_>) -> Option<String>,
    /// Contribute a structured change independently of the bounded transcript preview.
    pub patch: Option<fn(ToolCall<'_>) -> Option<FileDiff>>,
    /// Replay consecutive edits to the same file when the module knows the original content.
    pub net_patch: Option<NetPatch>,
    pub actions: &'static [Action],
}

/// Display decisions for a single render. The session retains all protocol state.
#[derive(Debug, PartialEq, Eq)]
pub struct Card {
    pub id: &'static str,
    pub icon: Icon,
    pub title: String,
    /// A notice to render independently of the disclosure state.
    pub warning: Option<String>,
    pub body: Option<String>,
    pub group: Option<String>,
    pub actions: Vec<Command>,
}

impl ToolPresentation {
    /// Start a declaration with safe plain-text fallback and no actions.
    pub const fn exact(id: &'static str, name: &'static str) -> Self {
        Self {
            id,
            matches: Matcher::Exact(name),
            icon: Icon::Tool,
            title: |_| None,
            warning: None,
            group: |_| None,
            body: |_| None,
            patch: None,
            net_patch: None,
            actions: &[],
        }
    }

    /// Match a family unless a longer prefix or an exact declaration is available.
    pub const fn prefix(id: &'static str, prefix: &'static str) -> Self {
        Self {
            matches: Matcher::Prefix(prefix),
            ..Self::exact(id, prefix)
        }
    }

    /// Delegate this tool's row to a dedicated event contribution.
    pub const fn hidden(id: &'static str, name: &'static str) -> Self {
        Self {
            matches: Matcher::Hidden(name),
            ..Self::exact(id, name)
        }
    }
}

/// Returns None when the caller must fall back to individual patches.
pub type NetPatch = fn(&[ToolCall<'_>]) -> Option<Vec<FileDiffHunk>>;
