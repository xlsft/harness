use harness_wire::harness::agent::v1::{FileDiff, FileDiffHunk};
use std::{collections::HashSet, fmt};

use crate::{
    Action, Card, Command, Context, FileTarget, Icon, Matcher, ToolCall, ToolPresentation, text,
};

const GENERIC_ID: &str = "workspace.generic";

/// Invalid startup declarations, including conflicts between feature modules.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum RegistryError {
    InvalidId(&'static str),
    DuplicateId(&'static str),
    EmptyMatcher(&'static str),
    DuplicateMatcher(Matcher),
    DuplicateCommand(&'static str, Command),
}

impl fmt::Display for RegistryError {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(formatter, "invalid tool registration: {self:?}")
    }
}

impl std::error::Error for RegistryError {}

/// Immutable startup registry shared by all windows. Empty registries render plain cards.
#[derive(Clone, Debug, Default)]
pub struct Registry {
    tools: Vec<ToolPresentation>,
}

impl Registry {
    /// Validate declarations and resolve precedence independently of installation order.
    pub fn new(modules: &[&[ToolPresentation]]) -> Result<Self, RegistryError> {
        let mut tools = Vec::new();
        let mut ids = HashSet::from([GENERIC_ID]);
        let mut matchers = HashSet::new();
        for &module in modules {
            for &tool in module {
                if !tool.id.contains('.') || tool.id.split('.').any(|part| part.trim().is_empty()) {
                    return Err(RegistryError::InvalidId(tool.id));
                }
                if !ids.insert(tool.id) {
                    return Err(RegistryError::DuplicateId(tool.id));
                }
                let matcher = match tool.matches {
                    Matcher::Hidden(name) => Matcher::Exact(name),
                    other => other,
                };
                if matches!(matcher, Matcher::Exact("") | Matcher::Prefix("")) {
                    return Err(RegistryError::EmptyMatcher(tool.id));
                }
                if !matchers.insert(matcher) {
                    return Err(RegistryError::DuplicateMatcher(matcher));
                }
                for (index, action) in tool.actions.iter().enumerate() {
                    if tool.actions[..index]
                        .iter()
                        .any(|item| item.command == action.command)
                    {
                        return Err(RegistryError::DuplicateCommand(tool.id, action.command));
                    }
                }
                tools.push(tool);
            }
        }
        tools.sort_unstable_by_key(|tool| match tool.matches {
            Matcher::Exact(_) | Matcher::Hidden(_) => 0,
            Matcher::Prefix(prefix) => usize::MAX - prefix.len(),
        });
        Ok(Self { tools })
    }

    fn resolve(&self, name: &str) -> Option<&ToolPresentation> {
        self.tools.iter().find(|tool| match tool.matches {
            Matcher::Exact(value) | Matcher::Hidden(value) => name == value,
            Matcher::Prefix(value) => name.starts_with(value),
        })
    }

    /// True when a registered event renderer replaces this exact tool.
    pub fn hidden(&self, name: &str) -> bool {
        self.resolve(name)
            .is_some_and(|tool| matches!(tool.matches, Matcher::Hidden(_)))
    }

    /// Look up a grouping key for adjacent rows without parsing their output.
    pub fn group(&self, call: ToolCall<'_>) -> Option<String> {
        (self.resolve(tool_name(call))?.group)(call)
    }

    /// Resolve a successful edit for a view that cannot read the session's disk.
    pub fn file_diff(&self, call: ToolCall<'_>) -> Option<FileDiff> {
        let result = call.finished?;
        if result.is_error || result.interrupted {
            return None;
        }
        (self.resolve(tool_name(call))?.patch?)(call)
    }

    /// Combine a file's successful edits, preserving an explicit empty result for a reverted file.
    pub fn net_patch(&self, calls: &[ToolCall<'_>]) -> Option<Vec<FileDiffHunk>> {
        let replay = self.resolve(tool_name(*calls.first()?))?.net_patch?;
        replay(calls)
    }

    /// Read a notice for a collapsed group without building output or resolving actions.
    pub fn warning(&self, call: ToolCall<'_>) -> Option<String> {
        (self.resolve(tool_name(call))?.warning?)(call)
    }

    /// Resolve feature contributions and fill absent fields from the generic transcript.
    pub fn present(&self, call: ToolCall<'_>, context: Context) -> Card {
        let name = tool_name(call);
        let tool = self.resolve(name);
        Card {
            id: tool.map_or(GENERIC_ID, |tool| tool.id),
            icon: tool.map_or(Icon::Tool, |tool| match tool.icon {
                Icon::Dynamic(resolve) => resolve(call),
                icon => icon,
            }),
            title: text::title(call, name, || tool.and_then(|tool| (tool.title)(call))),
            warning: tool
                .and_then(|tool| tool.warning)
                .and_then(|warning| warning(call)),
            body: text::body(call, tool.and_then(|tool| (tool.body)(call))),
            group: tool.and_then(|tool| (tool.group)(call)),
            actions: tool
                .into_iter()
                .flat_map(|tool| tool.actions)
                .filter(|action| action.allows(call, context))
                .map(|action| action.command)
                .collect(),
        }
    }

    fn action(&self, call: ToolCall<'_>, command: Command) -> Option<&Action> {
        self.resolve(tool_name(call))?
            .actions
            .iter()
            .find(|action| action.command == command)
    }

    /// Recheck a command against the current call and capabilities before dispatch.
    pub fn allows(&self, call: ToolCall<'_>, context: Context, command: Command) -> bool {
        self.action(call, command)
            .is_some_and(|action| action.allows(call, context))
    }

    /// Resolve a fresh destination only when a local provider is available.
    pub fn file_target(&self, call: ToolCall<'_>, context: Context) -> Option<FileTarget> {
        self.action(call, Command::OpenFile)?.target(call, context)
    }
}

/// Resolve the wire name from the actual start, falling back to the assistant reference.
pub fn tool_name(call: ToolCall<'_>) -> &str {
    call.started
        .map(|start| start.name.as_str())
        .filter(|name| !name.is_empty())
        .or_else(|| call.reference.map(|reference| reference.name.as_str()))
        .unwrap_or_default()
}
