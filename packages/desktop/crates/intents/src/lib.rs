//! Window actions shared by optional desktop features and the shell.

/// Request the activity panes for work linked to a particular session.
#[derive(Clone, PartialEq, gpui::Action)]
#[action(namespace = harness_intents, no_json)]
pub struct ShowActivity {
    /// Reject delayed activations after the user has switched sessions.
    pub session_id: String,
    /// Open the session's subagents.
    pub agents: bool,
    /// Open its background tasks.
    pub tasks: bool,
}
