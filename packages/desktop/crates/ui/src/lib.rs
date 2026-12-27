//! Feature-independent GPUI controls and layout primitives.

mod button;
mod copy;
mod diff;
mod fonts;
mod icons;
mod keycap;
mod layer;
mod mark;
mod masks;
mod menu;
mod modal;
pub mod motion;
pub mod pane;
mod preview;
mod progress;
mod rows;
mod selection;
mod surface;
mod theme;
mod tooltip;

use gpui::{Div, Styled, div};

pub use button::{Button, Button as IconButton, button, icon_button};
pub use copy::{CopyButton, copy_button};
pub use diff::{Diff, DiffAnchor, DiffAnnotations, DiffMode, DiffSide, diff_line, diff_stats};
pub use fonts::{MONO, SANS, mono};
pub use icons::{Icons, icon, monogram, status_icon, wordmark};
pub use keycap::{keycap, primary_shortcut};
pub use mark::{LoaderSize, compact_loading_row, loading_mark, loading_row};
pub use menu::{Menu, MenuAnchor, MenuItem, menu, menu_item, menu_loading};
pub use modal::{Modal, modal};
pub use preview::{PREVIEW_BYTES, Previews, decode_frame, decode_preview};
pub use progress::{download_percent, download_progress};
pub use rows::{RowFocus, folder_action, group_action, list_action, list_row};
pub use selection::{closest_index, selection_style};
pub use surface::Surface;
pub use theme::{PALETTES, Palette, Theme};
pub use tooltip::tooltip;

/// Build a horizontal group with vertically centered controls.
pub fn row() -> Div {
    div().flex().flex_row().items_center()
}

/// Build a vertical group that permits independently sized children.
pub fn column() -> Div {
    div().flex().flex_col()
}

/// Build a square, outlined surface with the current theme's text colors.
pub fn panel() -> Div {
    let theme = Theme::current();

    column()
        .border_1()
        .border_color(theme.line)
        .bg(theme.surface)
        .text_color(theme.text)
}
