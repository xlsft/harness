use std::sync::OnceLock;

use gpui::App;

/// Native proportional interface family used by the macOS and Cloudy Morning themes.
pub const SANS: &str = ".SystemUIFont";

/// Native fallback for the web theme's ui-monospace family.
#[cfg(target_os = "macos")]
pub const MONO: &str = "Menlo";

/// Native fixed-width fallback on Windows.
#[cfg(target_os = "windows")]
pub const MONO: &str = "Consolas";

/// System fixed-width fallback on Unix desktops.
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub const MONO: &str = "monospace";

/// Resolve the web theme's code font once from the desktop's installed families.
pub fn mono(cx: &App) -> &'static str {
    static FAMILY: OnceLock<&'static str> = OnceLock::new();
    FAMILY.get_or_init(|| resolve_mono(&cx.text_system().all_font_names()))
}

fn resolve_mono(installed: &[String]) -> &'static str {
    ["Cascadia Mono", "Cascadia Code", "JetBrains Mono"]
        .into_iter()
        .find(|family| {
            installed
                .iter()
                .any(|name| name.eq_ignore_ascii_case(family))
        })
        .unwrap_or(MONO)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn web_family_order_wins_over_installation_order() {
        let families = ["JetBrains Mono", "cascadia code", "Cascadia Mono"].map(String::from);
        assert_eq!(resolve_mono(&families), "Cascadia Mono");
        assert_eq!(resolve_mono(&families[..2]), "Cascadia Code");
        assert_eq!(resolve_mono(&families[..1]), "JetBrains Mono");
        assert_eq!(resolve_mono(&[]), MONO);
    }
}
