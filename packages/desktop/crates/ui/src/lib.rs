//! Feature-independent GPUI controls and layout primitives.

mod button;
mod theme;

use gpui::{Div, Styled, div};

pub use button::{Button, button};
pub use theme::Theme;

/// Fixed-width system typeface for native desktop windows.
#[cfg(target_os = "macos")]
pub const MONO: &str = "Menlo";

/// Fixed-width system typeface for native desktop windows.
#[cfg(target_os = "windows")]
pub const MONO: &str = "Consolas";

/// Fixed-width system typeface for native desktop windows.
#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub const MONO: &str = "monospace";

/// Build a horizontal group with vertically centered controls.
pub fn row() -> Div {
    div().flex().flex_row().items_center()
}

/// Build a vertical group that permits independently sized children.
pub fn column() -> Div {
    div().flex().flex_col()
}

/// Build a square, outlined surface with the current theme's text colors.
pub fn panel(theme: Theme) -> Div {
    column()
        .border_1()
        .border_color(theme.line)
        .bg(theme.surface)
        .text_color(theme.text)
}
