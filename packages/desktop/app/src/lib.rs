//! Compile-time composition of native tool presentations.
use harness_workspace::{Registry, RegistryError, ToolPresentation};

/// Only the application knows which optional modules are installed.
pub const MODULES: &[&[ToolPresentation]] = &[
    #[cfg(feature = "bash")]
    harness_bash::TOOLS,
    #[cfg(feature = "read")]
    harness_read::TOOLS,
    #[cfg(feature = "edit")]
    harness_edit::TOOLS,
    #[cfg(feature = "grep")]
    harness_grep::TOOLS,
    #[cfg(feature = "mcp")]
    harness_mcp::TOOLS,
];

/// Validate all declarations before opening a window.
pub fn tools() -> Result<Registry, RegistryError> {
    Registry::new(MODULES)
}
