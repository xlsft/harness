//! Compile-time composition of native tool presentations.
use harness_workspace::{Registry, RegistryError, ToolPresentation};

/// Only the application knows which optional modules are installed.
pub const MODULES: &[&[ToolPresentation]] = &[
    #[cfg(feature = "agents")]
    harness_agents::TOOLS,
    #[cfg(feature = "bash")]
    harness_bash::TOOLS,
    #[cfg(feature = "browser")]
    harness_browser::TOOLS,
    #[cfg(feature = "computer")]
    harness_computer::TOOLS,
    #[cfg(feature = "directories")]
    harness_directories::TOOLS,
    #[cfg(feature = "edit")]
    harness_edit::TOOLS,
    #[cfg(feature = "git")]
    harness_git::TOOLS,
    #[cfg(feature = "grep")]
    harness_grep::TOOLS,
    #[cfg(feature = "issues")]
    harness_issues::TOOLS,
    #[cfg(feature = "mcp")]
    harness_mcp::TOOLS,
    #[cfg(feature = "media")]
    harness_media::TOOLS,
    #[cfg(feature = "read")]
    harness_read::TOOLS,
    #[cfg(feature = "sessions")]
    harness_sessions::TOOLS,
    #[cfg(feature = "settings")]
    harness_settings::TOOLS,
    #[cfg(feature = "terminal")]
    harness_terminal::TOOLS,
    #[cfg(feature = "todo")]
    harness_todo::TOOLS,
    #[cfg(feature = "web")]
    harness_web::TOOLS,
];

/// Validate all declarations before opening a window.
pub fn tools() -> Result<Registry, RegistryError> {
    Registry::new(MODULES)
}

/// Install event renderers alongside the optional tool modules.
pub fn transcript(registry: std::sync::Arc<Registry>) -> harness_transcript::Transcript {
    harness_transcript::Transcript::new(registry).with_events(&[
        #[cfg(feature = "todo")]
        harness_transcript::EventPresentation {
            id: "todo.plan",
            placement: harness_todo::placement,
            render: harness_todo::render,
        },
    ])
}
