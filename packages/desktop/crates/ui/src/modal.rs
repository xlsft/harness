//! Window-level dialog shell shared by forms, search and confirmation views.

use crate::{Theme, column, icon_button, pane, row};
use gpui::{
    AnyElement, App, ElementId, FocusHandle, KeyDownEvent, MouseButton, Rgba, SharedString, Window,
    anchored, div, point, prelude::*, px,
};
use harness_locales::tt;
use std::rc::Rc;

type Dismiss = Rc<dyn Fn(&(), &mut Window, &mut App)>;

#[derive(Clone, Copy, PartialEq)]
enum Placement {
    Center,
    Top,
    Window(f32),
}

/// A modal owns layout and focus. Its caller owns visibility and form state.
#[derive(IntoElement)]
pub struct Modal {
    id: ElementId,
    title: SharedString,
    width: f32,
    placement: Placement,
    scroll: Option<gpui::ScrollHandle>,
    initial_focus: Option<FocusHandle>,
    header: Option<AnyElement>,
    body: Vec<AnyElement>,
    footer: Option<AnyElement>,
    dismiss: Option<Dismiss>,
}

/// Render this element only while the dialog is open, using a stable ID.
pub fn modal(id: impl Into<ElementId>, title: impl Into<SharedString>) -> Modal {
    Modal {
        id: id.into(),
        title: title.into(),
        width: 440.,
        placement: Placement::Center,
        scroll: None,
        initial_focus: None,
        header: None,
        body: Vec::new(),
        footer: None,
        dismiss: None,
    }
}

impl Modal {
    /// Set the maximum dialog width in logical pixels.
    pub fn width(mut self, width: f32) -> Self {
        self.width = width;
        self
    }

    /// Place a search panel near the top, reserving space below the results.
    pub fn top(mut self) -> Self {
        self.placement = Placement::Top;
        self
    }

    /// Size a window-style dialog within the desktop title bar and viewport insets.
    pub fn window(mut self, width: f32, height: f32) -> Self {
        self.width = width;
        self.placement = Placement::Window(height);
        self
    }

    /// Focus a field on mount. Otherwise focus the dialog, never a destructive action.
    pub fn initial_focus(mut self, focus: FocusHandle) -> Self {
        self.initial_focus = Some(focus);
        self
    }

    /// Replace the entire title bar, for example with a search editor.
    pub fn header(mut self, header: impl IntoElement) -> Self {
        self.header = Some(header.into_any_element());
        self
    }

    /// Bind the body to a scroll handle for keyboard-selected results.
    pub fn track_scroll(mut self, handle: &gpui::ScrollHandle) -> Self {
        self.scroll = Some(handle.clone());
        self
    }

    /// Keep actions visible when the form overflows its viewport.
    pub fn footer(mut self, actions: impl IntoElement) -> Self {
        self.footer = Some(actions.into_any_element());
        self
    }

    /// Request dismissal on Escape, a backdrop press or the title bar close button.
    pub fn on_dismiss(mut self, handler: impl Fn(&(), &mut Window, &mut App) + 'static) -> Self {
        self.dismiss = Some(Rc::new(handler));
        self
    }
}

impl ParentElement for Modal {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.body.extend(elements);
    }
}

// GPUI tab groups order stops but do not constrain traversal to the group.
fn cycle_focus(scope: &FocusHandle, backwards: bool, window: &mut Window, cx: &App) {
    let mut first = None;
    loop {
        if backwards {
            window.focus_prev();
        } else {
            window.focus_next();
        }
        if scope.contains_focused(window, cx) {
            return;
        }
        let current = window.focused(cx);
        if first == current {
            scope.focus(window);
            return;
        }
        if first.is_none() {
            first = current;
        }
    }
}

impl RenderOnce for Modal {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = Theme::current();

        let viewport = window.viewport_size();
        let compact = viewport.width < px(640.);
        let top = self.placement == Placement::Top;
        let height = match self.placement {
            Placement::Window(height) => Some(px(height)),
            _ => None,
        };
        let padding = if compact && height.is_some() {
            px(0.)
        } else if compact {
            px(12.)
        } else {
            px(24.)
        };
        let inset = if !compact && height.is_some() {
            px(52.)
        } else {
            padding
        };
        let scope = window.use_keyed_state(self.id.clone(), cx, |window, cx| {
            let previous = window.focused(cx).map(|focus| focus.downgrade());
            let scope = cx.focus_handle();
            self.initial_focus.as_ref().unwrap_or(&scope).focus(window);
            let restore = previous.clone();
            cx.on_release_in(window, move |_, window, cx| {
                if window.focused(cx).is_none()
                    && let Some(trigger) = restore.and_then(|focus| focus.upgrade())
                {
                    trigger.focus(window);
                }
            })
            .detach();
            (scope, previous)
        });
        let (focus, previous) = scope.read(cx).clone();
        let dismiss = self.dismiss.map(|close| {
            Rc::new(move |event: &(), window: &mut Window, cx: &mut App| {
                if let Some(trigger) = previous.as_ref().and_then(|focus| focus.upgrade()) {
                    trigger.focus(window);
                }
                close(event, window, cx);
            }) as Dismiss
        });
        let header = self.header.unwrap_or_else(|| {
            pane::header(self.title)
                .when(height.is_some(), |bar| {
                    bar.h(px(53.))
                        .px(px(20.))
                        .py(px(12.))
                        .gap(px(8.))
                        .font_weight(gpui::FontWeight::SEMIBOLD)
                        .window_control_area(gpui::WindowControlArea::Drag)
                })
                .when_some(dismiss.clone(), |bar, close| {
                    bar.child(
                        icon_button(
                            "close",
                            if height.is_some() { "close" } else { "x" },
                            tt("common.action.dismiss"),
                        )
                        .on_click(move |_, window, cx| close(&(), window, cx)),
                    )
                })
                .into_any_element()
        });
        let max_height = if top {
            viewport.height * 0.70
        } else {
            viewport.height - inset - padding
        };
        let dialog = column()
            .id("dialog")
            .occlude()
            .debug_selector(|| "modal-dialog".into())
            .track_focus(&focus)
            .tab_group()
            .min_w_0()
            .w(px(self.width).min(viewport.width - padding * 2.))
            .max_h(max_height.max(px(0.)))
            .when_some(height, |dialog, height| dialog.h(height))
            .overflow_hidden()
            .rounded(theme.panel_radius)
            .border_1()
            .border_color(theme.line_strong)
            .bg(theme.ground)
            .text_size(px(13.))
            .text_color(theme.text)
            .capture_key_down(move |event: &KeyDownEvent, window, cx| {
                if event.keystroke.key == "tab" {
                    cycle_focus(&focus, event.keystroke.modifiers.shift, window, cx);
                    cx.stop_propagation();
                }
            })
            .on_key_down({
                let dismiss = dismiss.clone();
                move |event: &KeyDownEvent, window, cx| {
                    if event.keystroke.key == "escape" {
                        cx.stop_propagation();
                        if let Some(close) = &dismiss {
                            close(&(), window, cx);
                        }
                    }
                }
            })
            .child(header)
            .child(
                column()
                    .id("modal-body")
                    .min_h_0()
                    .overflow_y_scroll()
                    .when_some(self.scroll, |view, handle| view.track_scroll(&handle))
                    .when(self.placement == Placement::Center, |body| {
                        body.p(px(16.)).gap(px(12.))
                    })
                    .when(height.is_some(), |body| body.flex_1().min_w_0())
                    .children(self.body),
            )
            .when_some(self.footer, |dialog, actions| {
                dialog.child(
                    row()
                        .flex_none()
                        .justify_end()
                        .border_t_1()
                        .border_color(theme.line)
                        .p(px(12.))
                        .child(actions),
                )
            });
        let backdrop = div()
            .id("backdrop")
            .absolute()
            .inset_0()
            .bg(Rgba {
                a: 0.6,
                ..theme.ground
            })
            .on_mouse_down(MouseButton::Left, move |_, window, cx| {
                cx.stop_propagation();
                if let Some(close) = &dismiss {
                    close(&(), window, cx);
                }
            });
        let overlay = column()
            .id(self.id)
            .occlude()
            .w(viewport.width)
            .h(viewport.height)
            .items_center()
            .when_else(
                top,
                |view| view.pt(viewport.height * 0.12),
                |view| view.justify_center().pt(inset).pb(padding),
            )
            .child(backdrop)
            .when(height.is_some() && !compact, |view| {
                view.child(
                    div()
                        .absolute()
                        .top_0()
                        .left_0()
                        .w_full()
                        .h(px(52.))
                        .occlude()
                        .window_control_area(gpui::WindowControlArea::Drag)
                        .on_mouse_down(MouseButton::Left, |_, window, cx| {
                            cx.stop_propagation();
                            window.start_window_move();
                        }),
                )
            })
            .child(dialog);
        crate::layer::layer(anchored().position(point(px(0.), px(0.))).child(overlay))
    }
}

#[cfg(test)]
mod tests;
