use crate::{Theme, row};
use gpui::{Div, ElementId, Stateful, prelude::*, px};

/// Keyboard ownership of an action in a list.
#[derive(Clone, Copy, PartialEq, Eq)]
pub enum RowFocus {
    /// Tab to this row and activate it with Enter or Space.
    Item,
    /// The parent handles arrow navigation for the whole group.
    Group,
}

/// Build a compact list item. Passive rows can still present a tooltip.
pub fn list_row(id: impl Into<ElementId>) -> Stateful<Div> {
    let theme = Theme::current();

    row()
        .id(id)
        .h(px(28.))
        .flex_none()
        .px(px(9.))
        .gap(px(9.))
        .rounded(theme.control_radius)
        .overflow_hidden()
        .whitespace_nowrap()
        .text_size(px(12.5))
        .text_color(theme.text)
}

fn focus(view: Stateful<Div>) -> Stateful<Div> {
    let theme = Theme::current();

    view.tab_index(0)
        .focus(|style| style.bg(theme.raised).text_color(theme.strong))
}

/// Make a list item an independent tab stop.
pub fn list_action(view: Stateful<Div>) -> Stateful<Div> {
    focus(group_action(view))
}

/// Give a grouped list or menu item pointer feedback while its parent handles keys.
pub fn group_action(view: Stateful<Div>) -> Stateful<Div> {
    let theme = Theme::current();

    view.cursor_pointer()
        .hover(|style| style.bg(theme.hover))
        .active(|style| style.bg(theme.raised))
}

/// Highlight a folder choice or picker on hover, preserving the group's tab order.
pub fn folder_action(view: Stateful<Div>, owner: RowFocus) -> Stateful<Div> {
    let theme = Theme::current();

    view.cursor_pointer()
        .when(owner == RowFocus::Item, focus)
        .hover(|style| style.bg(theme.raised).text_color(theme.strong))
        .active(|style| style.bg(theme.hover))
}
