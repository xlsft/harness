//! Typed, renderer-independent contributions to the session workspace.

mod action;
mod registry;
mod text;

pub use action::{Action, Command, Context, FileTarget};
pub use harness_session::ToolCall;
pub use registry::{Registry, RegistryError, tool_name};
pub use text::{content, input_json, result_json};

/// Match a single tool or a family of tools by its case-sensitive wire name.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Matcher {
    Exact(&'static str),
    Prefix(&'static str),
}

/// Semantic glyph selected by a presentation and drawn by the host.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Icon {
    Tool,
    Terminal,
    File,
    Diff,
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
