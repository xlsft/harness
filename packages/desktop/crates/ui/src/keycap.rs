use gpui::{Div, prelude::*, px};

use crate::{Theme, row};

/// Draw one keyboard label using the standard shortcut dimensions.
pub fn keycap(key: &'static str, theme: Theme) -> Div {
    row()
        .flex_none()
        .justify_center()
        .min_w(px(16.))
        .h(px(16.))
        .rounded(px(4.))
        .border_1()
        .border_color(theme.line_strong)
        .text_size(px(10.5))
        .child(key)
}

/// Show the platform shortcut modifier followed by the supplied key label.
pub fn primary_shortcut(key: &'static str, theme: Theme) -> Div {
    let modifier = if cfg!(target_os = "macos") {
        "⌘"
    } else {
        "Ctrl"
    };
    row()
        .gap(px(2.))
        .child(keycap(modifier, theme))
        .child(keycap(key, theme))
}
