use crate::{ToolCall, input_json};

/// Operations a tool row can request from the host.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Command {
    InterruptTurn,
    BackgroundToolCall,
    OpenFile,
}

/// Capabilities of the active session and window, refreshed before dispatch.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct Context {
    pub remote: bool,
    pub interruptible: bool,
    pub can_open_file: bool,
}

/// A suggested destination. The host must validate paths before opening them.
#[derive(Debug, PartialEq, Eq)]
pub struct FileTarget {
    pub path: String,
    pub line: Option<u32>,
}

impl FileTarget {
    /// Extract a file path and optional one-based offset from bounded tool input.
    /// Preserve path spelling. The host still checks the resolved path against its workspace.
    pub fn from_input(call: ToolCall<'_>) -> Option<Self> {
        let input: serde_json::Value = serde_json::from_str(input_json(call)?).ok()?;
        let path = input["file_path"].as_str()?;
        if path.trim().is_empty() || path.chars().any(char::is_control) {
            return None;
        }
        let line = input["offset"]
            .as_u64()
            .and_then(|line| u32::try_from(line).ok())
            .filter(|line| *line > 0);
        Some(Self {
            path: path.into(),
            line,
        })
    }
}

/// An operation with a feature-owned eligibility or destination function.
#[derive(Clone, Copy, Debug)]
pub struct Action {
    pub(crate) command: Command,
    handler: Handler,
}

#[derive(Clone, Copy, Debug)]
enum Handler {
    Predicate(fn(ToolCall<'_>, Context) -> bool),
    File(fn(ToolCall<'_>) -> Option<FileTarget>),
}

impl Action {
    /// Declare a session operation. File operations require a destination instead.
    pub const fn new(command: Command, eligible: fn(ToolCall<'_>, Context) -> bool) -> Self {
        assert!(
            !matches!(command, Command::OpenFile),
            "use Action::open_file"
        );
        Self {
            command,
            handler: Handler::Predicate(eligible),
        }
    }

    /// Declare a destination for a local file provider.
    pub const fn open_file(target: fn(ToolCall<'_>) -> Option<FileTarget>) -> Self {
        Self {
            command: Command::OpenFile,
            handler: Handler::File(target),
        }
    }

    pub(crate) fn allows(&self, call: ToolCall<'_>, context: Context) -> bool {
        match self.handler {
            Handler::Predicate(check) => check(call, context),
            Handler::File(_) => self.target(call, context).is_some(),
        }
    }

    pub(crate) fn target(&self, call: ToolCall<'_>, context: Context) -> Option<FileTarget> {
        if !context.can_open_file || context.remote {
            return None;
        }
        match self.handler {
            Handler::File(target) => target(call),
            Handler::Predicate(_) => None,
        }
    }
}
