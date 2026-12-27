//! Layout and state displays shared by native workspace panes.

use crate::{LoaderSize, Theme, button, column, icon, list_action, loading_mark, row, tooltip};
use gpui::{
    App, ClickEvent, CursorStyle, Div, ElementId, SharedString, Stateful, Window, div, prelude::*,
    px,
};
use harness_locales::tt;

mod header;
mod suggestion;
mod tabs;
pub use header::{WorkspaceHeader, workspace_header};
pub use suggestion::{Suggestion, suggestion};
pub use tabs::{TabCommand, TabMenu, TabMenus};

pub use crate::button::switch;
pub use crate::list_row as item;

/// Create a full-height content area whose children can shrink independently.
pub fn frame() -> Div {
    let theme = Theme::current();

    column()
        .size_full()
        .min_w_0()
        .min_h_0()
        .overflow_hidden()
        .bg(theme.ground)
        .text_color(theme.text)
        .text_size(px(13.))
}

fn bar() -> Div {
    let theme = Theme::current();

    row()
        .flex_none()
        .min_w_0()
        .h(px(44.))
        .border_b_1()
        .border_color(theme.line)
}

/// Draw the pane title with trailing space for owner-provided window controls.
pub fn header(title: impl Into<SharedString>) -> Div {
    let theme = Theme::current();

    let title = title.into();
    bar().gap(px(2.)).pl(px(12.)).pr(px(6.)).child(
        div()
            .flex_1()
            .min_w_0()
            .truncate()
            .text_size(px(14.))
            .text_color(theme.strong)
            .child(title),
    )
}

/// Keep the new-tab affordance immediately after the scrolling list, before flexible space.
pub fn workspace_strip(
    id: &'static str,
    scroll: &gpui::ScrollHandle,
    tabs: impl IntoIterator<Item = impl IntoElement>,
    add_label: &'static str,
    disabled: bool,
    on_add: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
) -> Div {
    let theme = Theme::current();
    row()
        .h_full()
        .min_w_0()
        .flex_1()
        .child(
            row()
                .id(id)
                .h_full()
                .min_w_0()
                .overflow_x_scroll()
                .track_scroll(scroll)
                .children(tabs),
        )
        .child(
            row()
                .id("workspace-new")
                .debug_selector(|| "workspace-new".into())
                .flex_none()
                .w(px(36.))
                .h_full()
                .justify_center()
                .border_r_1()
                .border_color(theme.line)
                .tooltip(tooltip(add_label))
                .child(icon(
                    "plus",
                    15.,
                    if disabled {
                        theme.disabled
                    } else {
                        theme.muted
                    },
                ))
                .when(!disabled, |add| list_action(add).on_click(on_add)),
        )
}

/// Open a panel action menu using the same overflow control as the workspace header.
pub fn workspace_menu(id: &'static str, label: &'static str) -> crate::Menu {
    let theme = Theme::current();
    crate::menu(
        id,
        row()
            .id("workspace-menu")
            .size(px(30.))
            .justify_center()
            .tooltip(tooltip(label))
            .child(icon("more", 15., theme.strong)),
    )
}

/// Create a secondary toolbar beneath the window controls.
pub fn toolbar() -> Div {
    bar().px(px(8.)).gap(px(8.))
}

/// Create a vertical scroll region with a stable ID and room for stacked sections.
pub fn body(id: impl Into<ElementId>) -> Stateful<Div> {
    let theme = Theme::current();

    column()
        .id(id)
        .flex_1()
        .min_h_0()
        .min_w_0()
        .overflow_y_scroll()
        .p(px(12.))
        .gap(px(6.))
        .text_color(theme.text)
}

/// Start a section with a compact heading and optional trailing count or controls.
pub fn section(title: impl Into<SharedString>) -> Div {
    let theme = Theme::current();

    let title = title.into();
    row()
        .flex_none()
        .min_w_0()
        .px(px(2.))
        .pt(px(2.))
        .pb(px(4.))
        .gap(px(6.))
        .text_size(px(12.))
        .text_color(theme.muted)
        .child(div().min_w_0().truncate().child(title))
}

/// Treat the checkbox and its label as one focusable, keyboard-activated target.
pub fn checkbox(
    id: impl Into<ElementId>,
    label: impl Into<SharedString>,
    checked: bool,
) -> Stateful<Div> {
    let theme = Theme::current();
    let label = label.into();
    let (glyph, color) = if checked {
        ("checkbox-checked", theme.accent)
    } else {
        ("checkbox", theme.muted)
    };
    list_action(row().id(id))
        .flex_none()
        .min_w_0()
        .gap(px(6.))
        .child(icon(glyph, 16., color))
        .child(label)
}

/// Display a short title with an optional second line of supporting text.
pub fn caption(title: impl Into<SharedString>, detail: impl Into<SharedString>) -> Div {
    let theme = Theme::current();

    let text = title.into();
    let description = detail.into();
    column()
        .min_w_0()
        .flex_1()
        .child(div().truncate().text_color(theme.strong).child(text))
        .when(!description.is_empty(), |view| {
            view.child(
                div()
                    .truncate()
                    .text_size(px(11.5))
                    .text_color(theme.muted)
                    .child(description),
            )
        })
}

/// Draw a section heading in the settings editor.
pub fn setting_heading(title: impl Into<SharedString>) -> Div {
    div()
        .flex_none()
        .text_size(px(15.))
        .font_weight(gpui::FontWeight::SEMIBOLD)
        .text_color(Theme::current().strong)
        .child(title.into())
}

/// Align a control to the right of its visible setting label.
pub fn setting(label: impl Into<SharedString>, control: impl IntoElement) -> Div {
    setting_detail(label, "", control)
}

/// Pair a setting with wrapping supporting text below its label.
pub fn setting_detail(
    label: impl Into<SharedString>,
    description: impl Into<SharedString>,
    control: impl IntoElement,
) -> Div {
    let theme = Theme::current();

    let label = label.into();
    let description = description.into();
    let surface = theme.ground.blend(gpui::Rgba {
        a: 0.05,
        ..theme.strong
    });
    row()
        .flex_none()
        .min_w_0()
        .flex_wrap()
        .justify_between()
        .gap(px(16.))
        .py(px(13.))
        .px(px(15.))
        .rounded(theme.box_radius)
        .bg(surface)
        .child(
            column()
                .min_w_0()
                .flex_grow()
                .gap(px(4.))
                .child(
                    div()
                        .text_size(px(13.))
                        .font_weight(gpui::FontWeight::MEDIUM)
                        .text_color(theme.strong)
                        .child(label),
                )
                .when(!description.is_empty(), |label| {
                    label.flex_basis(px(180.)).child(
                        div()
                            .text_size(px(12.))
                            .line_height(px(17.4))
                            .text_color(theme.muted)
                            .child(description),
                    )
                }),
        )
        .child(control)
}

/// Use a consistent chevron trigger for choosing one value from a menu.
pub fn select_menu(id: impl Into<ElementId>, label: impl Into<SharedString>) -> crate::Menu {
    let theme = Theme::current();

    let label = label.into();
    crate::menu(
        id,
        row()
            .min_w_0()
            .flex_grow()
            .gap(px(8.))
            .child(div().flex_grow().min_w_0().truncate().child(label))
            .child(icon("down", 12., theme.muted)),
    )
}

/// Pair a localized visible label with a control owned by the form.
pub fn field(label: impl Into<SharedString>, control: impl IntoElement) -> Div {
    let theme = Theme::current();

    let label = label.into();
    column()
        .flex_none()
        .min_w_0()
        .gap(px(6.))
        .child(div().text_color(theme.text).text_size(px(12.)).child(label))
        .child(control)
}

/// The text shown in a tab and the detail revealed on hover.
pub struct TabLabel {
    pub text: SharedString,
    pub hint: SharedString,
}

impl<T: Into<SharedString>> From<T> for TabLabel {
    fn from(title: T) -> Self {
        let text = title.into();
        Self {
            hint: text.clone(),
            text,
        }
    }
}

fn tab_label(
    id: impl Into<ElementId>,
    leading: Option<gpui::AnyElement>,
    title: impl Into<TabLabel>,
    selected: bool,
    workspace: bool,
) -> Stateful<Div> {
    let theme = Theme::current();

    let TabLabel { text, hint } = title.into();
    row()
        .id(id)
        .cursor_pointer()
        .tab_index(0)
        .tab_stop(selected)
        .hover(|style| style.text_color(theme.strong))
        .focus(|style| style.text_color(theme.strong))
        .min_w_0()
        .pr(px(12.))
        .gap(px(8.))
        .text_size(px(12.))
        .text_color(if selected { theme.strong } else { theme.muted })
        .child(crate::tooltip::live_hint(
            "tab-label",
            row()
                .min_w_0()
                .when(workspace, |label| label.h_full())
                .pl(px(12.))
                .gap(px(8.))
                .children(leading)
                .child(div().min_w_0().truncate().child(text)),
            hint,
        ))
}

/// Arrange filter choices in a wrapping group instead of scrolling the pane.
pub fn filter_tabs() -> Div {
    row().flex_none().min_w_0().flex_wrap().gap(px(2.))
}

/// Display a compact choice within a filter group.
pub fn filter_tab(
    id: impl Into<ElementId>,
    title: impl Into<SharedString>,
    selected: bool,
) -> Stateful<Div> {
    let theme = Theme::current();

    tab_label(id, None, title, selected, false)
        .py(px(4.))
        .border_1()
        .border_color(gpui::transparent_black())
        .when(selected, |tab| {
            tab.border_color(theme.line).bg(theme.raised)
        })
}

/// Keep a changing status hint separate from the tab label and close target.
pub fn tab_status(content: Div, hint: impl Into<SharedString>) -> impl IntoElement {
    crate::tooltip::live_hint(
        "tab-status",
        content.flex_none().text_size(px(11.)),
        hint.into(),
    )
}

/// Add the shared workspace close button and Delete key to a tab without activating it.
pub fn closable_tab(
    tab: Stateful<Div>,
    selected: bool,
    disabled: bool,
    close: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
) -> Stateful<Div> {
    let close = std::rc::Rc::new(close);
    let activate = close.clone();
    let mut button = crate::icon_button("tab-close", "close", tt("common.tabs.close"))
        .size(11.)
        .inline_icon()
        .disabled(disabled)
        .on_click(move |event, window, cx| {
            cx.stop_propagation();
            activate(event, window, cx);
        });
    if !selected {
        button = button.reveal_on_hover("workspace-tab");
    }
    tab.group("workspace-tab")
        .pr(px(8.))
        .child(button)
        .on_key_down(move |event, window, cx| {
            if event.keystroke.key == "delete"
                && event.keystroke.modifiers.number_of_modifiers() == 0
            {
                cx.stop_propagation();
                if !event.is_held && !disabled {
                    close(&ClickEvent::default(), window, cx);
                }
            }
        })
}

/// Create a workspace tab whose activation remains with its pane.
pub fn tab(
    id: impl Into<ElementId>,
    title: impl Into<SharedString>,
    selected: bool,
) -> Stateful<Div> {
    workspace_tab(id, title, selected, None)
}

/// Place an optional icon, progress indicator or page initial before a workspace tab label.
pub fn workspace_tab(
    id: impl Into<ElementId>,
    title: impl Into<TabLabel>,
    selected: bool,
    leading: Option<gpui::AnyElement>,
) -> Stateful<Div> {
    let theme = Theme::current();

    tab_label(id, leading, title, selected, true)
        .relative()
        .flex_none()
        .h_full()
        .pb(px(2.))
        .max_w(px(208.))
        .border_r_1()
        .border_color(theme.line)
        .when(selected, |tab| {
            tab.bg(theme.surface).child(
                div()
                    .absolute()
                    .bottom_0()
                    .left_0()
                    .w_full()
                    .h(px(2.))
                    .bg(theme.accent),
            )
        })
}

/// Draw a horizontal drag target. The layout owner handles sizing and persistence.
pub fn resize_handle(id: impl Into<ElementId>) -> Stateful<Div> {
    let theme = Theme::current();

    row()
        .id(id)
        .flex_none()
        .w(px(6.))
        .h_full()
        .justify_center()
        .cursor(CursorStyle::ResizeLeftRight)
        .hover(|style| style.bg(theme.hover))
        .active(|style| style.bg(theme.accent))
        .child(div().w(px(1.)).h_full().bg(theme.divider))
}

fn status() -> Div {
    let theme = Theme::current();

    column()
        .flex_1()
        .min_h_0()
        .min_w_0()
        .items_center()
        .justify_center()
        .text_center()
        .text_size(px(12.))
        .text_color(theme.muted)
        .gap(px(8.))
        .p(px(16.))
}

/// Center only the brand mark in the available pane, without a visible caption.
pub fn opening() -> Div {
    status().child(
        loading_mark("pane-loading", LoaderSize::Pane)
            .debug_selector(|| "pane-opening-mark".into()),
    )
}

/// Indicate an initial load without replacing an existing pane toolbar.
pub fn loading() -> Div {
    loading_status(tt("common.status.loading"))
}

/// Display the first-load mark with a domain-specific status message.
pub fn loading_status(label: impl Into<SharedString>) -> Div {
    let label = label.into();
    opening().child(label)
}

/// Explain an empty pane. An empty glyph or description omits the corresponding slot.
pub fn empty(
    glyph: &str,
    title: impl Into<SharedString>,
    description: impl Into<SharedString>,
) -> Div {
    empty_state(EmptyLayout::Panel, glyph, title.into(), description.into())
}

/// Let the empty state and its actions take their natural height between page sections.
pub fn inline_empty(
    glyph: &str,
    title: impl Into<SharedString>,
    description: impl Into<SharedString>,
) -> Div {
    empty_state(EmptyLayout::Inline, glyph, title.into(), description.into())
}

enum EmptyLayout {
    Panel,
    Inline,
}

fn empty_state(
    layout: EmptyLayout,
    glyph: &str,
    title: SharedString,
    description: SharedString,
) -> Div {
    let theme = Theme::current();
    let (view, heading, detail) = match layout {
        EmptyLayout::Panel => (status(), theme.strong, theme.muted),
        EmptyLayout::Inline => (
            column()
                .flex_none()
                .min_w_0()
                .items_center()
                .text_center()
                .text_size(px(12.))
                .gap(px(12.))
                .py(px(40.)),
            theme.muted,
            theme.dimmed,
        ),
    };
    view.when(!glyph.is_empty(), |view| {
        let glyph = icon(glyph, 26., theme.muted);
        match layout {
            EmptyLayout::Panel => view.child(glyph),
            EmptyLayout::Inline => view.child(
                row()
                    .debug_selector(|| "inline-empty-icon".into())
                    .flex_none()
                    .size(px(56.))
                    .rounded_full()
                    .border_1()
                    .border_color(theme.line)
                    .justify_center()
                    .child(glyph),
            ),
        }
    })
    .child(div().text_size(px(14.)).text_color(heading).child(title))
    .when(!description.is_empty(), |view| {
        view.child(
            div()
                .debug_selector(|| "empty-description".into())
                .text_color(detail)
                .max_w(px(384.))
                .child(description),
        )
    })
}

/// Semantic tone for a status bar between a pane toolbar and its content.
pub enum Notice {
    Error,
    Warning,
    Info,
}

/// Preserve space for the stage even when a translated error wraps to several lines.
pub fn notice(
    id: impl Into<ElementId>,
    tone: Notice,
    message: impl Into<SharedString>,
) -> Stateful<Div> {
    let theme = Theme::current();
    let tint = match tone {
        Notice::Error => theme.bad,
        Notice::Warning => theme.warn,
        Notice::Info => theme.muted,
    };
    let message = message.into();
    row()
        .id(id)
        .flex_none()
        .min_w_0()
        .max_h(gpui::relative(0.5))
        .overflow_y_scroll()
        .border_b_1()
        .border_color(theme.line)
        .px(px(12.))
        .py(px(6.))
        .gap(px(8.))
        .child(
            div()
                .flex_1()
                .min_w_0()
                .text_size(px(12.))
                .line_height(px(16.))
                .text_color(tint)
                .child(message),
        )
}

/// Show an already translated domain error without triggering a request.
pub fn error(message: impl Into<SharedString>) -> Div {
    let theme = Theme::current();

    let message = message.into();
    status().child(div().text_color(theme.bad).child(message))
}

/// Show a translated error with a keyboard-accessible retry action.
pub fn retry(
    message: impl Into<SharedString>,
    handler: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
) -> Div {
    error(message).child(button("pane-retry", tt("common.action.retry")).on_click(handler))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[gpui::test]
    fn opening_centers_the_mark_without_reserving_caption_space(cx: &mut gpui::TestAppContext) {
        struct Example;
        impl Render for Example {
            fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
                frame().child(opening())
            }
        }
        let (_, cx) = cx.add_window_view(|_, _| Example);
        for (width, height) in [(320., 241.), (768., 511.)] {
            cx.simulate_resize(gpui::size(px(width), px(height)));
            cx.run_until_parked();
            let mark = cx.debug_bounds("pane-opening-mark").unwrap();
            assert_eq!(mark.size, gpui::size(px(28.), px(19.)));
            assert_eq!(mark.center(), gpui::point(px(width / 2.), px(height / 2.)));
        }
    }

    #[gpui::test]
    fn workspace_add_follows_the_tabs_and_leaves_the_controls_at_the_edge(
        cx: &mut gpui::TestAppContext,
    ) {
        struct Example;
        impl Render for Example {
            fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
                workspace_header(None)
                    .strip(workspace_strip(
                        "tabs",
                        &gpui::ScrollHandle::new(),
                        [workspace_tab(
                            "example",
                            "Example",
                            true,
                            Some(icon("chat", 13., Theme::current().strong).into_any_element()),
                        )
                        .debug_selector(|| "first-tab".into())],
                        "New",
                        false,
                        |_, _, _| {},
                    ))
                    .controls(
                        "Example",
                        div().size(px(30.)).debug_selector(|| "last-control".into()),
                    )
                    .debug_selector(|| "header".into())
            }
        }
        let (_, cx) = cx.add_window_view(|_, _| Example);
        cx.simulate_resize(gpui::size(px(800.), px(600.)));
        cx.run_until_parked();
        let header = cx.debug_bounds("header").unwrap();
        let first = cx.debug_bounds("first-tab").unwrap();
        let add = cx.debug_bounds("workspace-new").unwrap();
        let last = cx.debug_bounds("last-control").unwrap();
        assert_eq!(header.size.height, px(44.));
        assert_eq!(first.left(), header.left());
        assert_eq!(first.right(), add.left());
        assert_eq!(add.size.width, px(36.));
        assert_eq!(add.size.height, px(43.));
        assert_eq!(header.right() - last.right(), px(6.));
        for (width, height) in [(319., 80.), (320., 44.)] {
            cx.simulate_resize(gpui::size(px(width), px(600.)));
            cx.run_until_parked();
            let header = cx.debug_bounds("header").unwrap();
            let tab = cx.debug_bounds("first-tab").unwrap();
            let control = cx.debug_bounds("last-control").unwrap();
            assert_eq!(header.size.height, px(height));
            assert_eq!(tab.top() >= control.bottom(), width < 320.);
        }
    }

    #[gpui::test]
    fn tab_hints_follow_content_changes_without_stealing_the_close_target(
        cx: &mut gpui::TestAppContext,
    ) {
        use crate::tooltip::PaintedHints;
        use std::time::Duration;
        struct Example {
            url: &'static str,
            errors: &'static str,
            closes: usize,
        }
        impl Render for Example {
            fn render(&mut self, _: &mut Window, cx: &mut gpui::Context<Self>) -> impl IntoElement {
                let tab = workspace_tab(
                    "tab",
                    TabLabel {
                        text: "Example".into(),
                        hint: self.url.into(),
                    },
                    true,
                    None,
                )
                .debug_selector(|| "tab".into())
                .child(tab_status(
                    div().debug_selector(|| "count".into()).child(self.errors),
                    self.errors,
                ));
                row()
                    .h(px(44.))
                    .child(PaintedHints::marker(None))
                    .child(closable_tab(
                        tab,
                        true,
                        false,
                        cx.listener(|this, _, _, _| this.closes += 1),
                    ))
            }
        }

        let hints = PaintedHints::install(cx);
        let (view, cx) = cx.add_window_view(|_, _| Example {
            url: "before",
            errors: "1",
            closes: 0,
        });
        cx.simulate_resize(gpui::size(px(480.), px(200.)));
        cx.run_until_parked();
        let tab = cx.debug_bounds("tab").unwrap();
        let count = cx.debug_bounds("count").unwrap();
        assert_eq!(tab.right() - count.right(), px(28.));
        let title = gpui::point(tab.left() + px(16.), count.center().y);
        cx.simulate_mouse_move(title, None, Default::default());
        cx.run_until_parked();
        cx.background_executor
            .advance_clock(Duration::from_millis(250));
        view.update(cx, |view, cx| {
            view.url = "pending";
            cx.notify()
        });
        cx.run_until_parked();
        cx.background_executor
            .advance_clock(Duration::from_millis(300));
        cx.run_until_parked();
        hints.assert_visible(&["pending"]);
        view.update(cx, |view, cx| {
            view.url = "current";
            cx.notify()
        });
        cx.run_until_parked();
        hints.assert_visible(&["current"]);
        view.update(cx, |view, cx| {
            view.url = "";
            cx.notify()
        });
        cx.run_until_parked();
        hints.assert_visible(&[]);
        view.update(cx, |view, cx| {
            view.url = "current";
            cx.notify()
        });
        cx.run_until_parked();
        cx.simulate_mouse_move(count.center(), None, Default::default());
        cx.run_until_parked();
        cx.background_executor
            .advance_clock(Duration::from_millis(550));
        cx.run_until_parked();
        hints.assert_visible(&["1"]);
        view.update(cx, |view, cx| {
            view.errors = "9";
            cx.notify()
        });
        cx.run_until_parked();
        hints.assert_visible(&["9"]);
        let close = gpui::point(tab.right() - px(19.), tab.top() + px(3.));
        cx.simulate_mouse_move(close, None, Default::default());
        cx.run_until_parked();
        cx.background_executor
            .advance_clock(Duration::from_millis(550));
        cx.run_until_parked();
        hints.assert_visible(&[]);
        cx.simulate_click(close, Default::default());
        view.update(cx, |view, cx| {
            assert_eq!(view.closes, 1);
            view.url = "";
            cx.notify()
        });
        cx.run_until_parked();
        cx.simulate_mouse_move(title, None, Default::default());
        cx.run_until_parked();
        cx.background_executor
            .advance_clock(Duration::from_millis(550));
        cx.run_until_parked();
        hints.assert_visible(&[]);
    }

    #[gpui::test]
    fn delete_only_closes_an_enabled_tab_and_never_selects_it(cx: &mut gpui::TestAppContext) {
        struct Example {
            focus: gpui::FocusHandle,
            disabled: bool,
            closed: usize,
            selected: bool,
        }
        impl Render for Example {
            fn render(&mut self, _: &mut Window, cx: &mut gpui::Context<Self>) -> impl IntoElement {
                let tab = tab("work-tab", "Work", false)
                    .track_focus(&self.focus)
                    .on_click(cx.listener(|this, _, _, _| this.selected = true));
                toolbar().child(closable_tab(
                    tab,
                    false,
                    self.disabled,
                    cx.listener(|this, _, _, _| this.closed += 1),
                ))
            }
        }
        let (view, cx) = cx.add_window_view(|window, cx| {
            let focus = cx.focus_handle();
            window.focus(&focus);
            Example {
                focus,
                disabled: true,
                closed: 0,
                selected: false,
            }
        });
        cx.run_until_parked();
        cx.simulate_keystrokes("delete");
        view.update(cx, |example, cx| {
            assert_eq!(example.closed, 0);
            example.disabled = false;
            cx.notify();
        });
        cx.run_until_parked();
        cx.simulate_keystrokes("delete");
        view.read_with(cx, |example, _| {
            assert_eq!(example.closed, 1);
            assert!(!example.selected);
        });
    }

    #[gpui::test]
    fn filter_choices_wrap_in_narrow_panes(cx: &mut gpui::TestAppContext) {
        struct Example;
        impl Render for Example {
            fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
                filter_tabs()
                    .w(px(120.))
                    .children(["first", "second"].map(|id| {
                        filter_tab(id, id, id == "first")
                            .w(px(80.))
                            .debug_selector(move || id.to_string())
                    }))
            }
        }

        let (_, cx) = cx.add_window_view(|_, _| Example);
        cx.simulate_resize(gpui::size(px(800.), px(600.)));
        cx.run_until_parked();
        let first = cx.debug_bounds("first").unwrap();
        let second = cx.debug_bounds("second").unwrap();
        assert_eq!(first.left(), second.left());
        assert_eq!(second.top() - first.bottom(), px(2.));
    }

    #[test]
    fn pane_chrome_stays_aligned_when_body_space_is_limited() {
        for mode in ["dark", "light"] {
            Theme::set_mode(mode);
            for mut bar in [header("Title"), toolbar()] {
                assert_eq!(bar.style().size.height, Some(px(44.).into()));
                assert_eq!(bar.style().flex_shrink, Some(0.));
            }
            assert_eq!(body("body").style().min_size.height, Some(px(0.).into()));
        }
    }
}
