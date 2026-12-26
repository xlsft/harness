use gpui::{Context, Div, FontWeight, MouseButton, Window, WindowControlArea, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, icon_button, row, tooltip};

use super::{
    Shell,
    navigation::{SIDEBAR_WIDTH, narrow, title},
};

const TRAFFIC_LIGHT_INSET: f32 = 84.;
const COMPACT_HEADER_WIDTH: f32 = 640.;

fn drag_region() -> Div {
    div()
        .h_full()
        .flex_1()
        .window_control_area(WindowControlArea::Drag)
        .on_mouse_down(MouseButton::Left, |event, window, _| {
            if event.click_count == 2 {
                #[cfg(target_os = "macos")]
                window.titlebar_double_click();
                #[cfg(not(target_os = "macos"))]
                window.zoom_window();
            } else {
                window.start_window_move();
            }
        })
}

fn unavailable(label: &str) -> String {
    format_tt("{0} is not available in this build.", &[&label])
}

fn session_tools(theme: Theme, compact: bool) -> Div {
    let tools = [
        ("tasks", tt("Tasks"), true),
        ("terminal", tt("Terminal"), true),
        ("globe", tt("Browser"), false),
        ("folder", tt("Files"), false),
        ("diff", tt("Changes"), false),
        ("more", tt("More tools"), true),
    ];
    row().gap(px(6.)).flex_none().children(
        tools
            .into_iter()
            .filter(|(_, _, keep)| !compact || *keep)
            .map(|(name, label, _)| {
                icon_button(name, name, unavailable(label), theme).disabled(true)
            }),
    )
}

impl Shell {
    pub(super) fn header(&self, theme: Theme, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let expanded = self.sidebar_visible(window);
        let sidebar_only = expanded && narrow(window);
        let left = if cfg!(target_os = "macos") && !window.is_fullscreen() {
            TRAFFIC_LIGHT_INSET
        } else {
            12.
        };
        let compact = window.viewport_size().width
            < px(COMPACT_HEADER_WIDTH + if expanded { SIDEBAR_WIDTH } else { 0. });
        let navigation = row()
            .flex_none()
            .h_full()
            .pl(px(left))
            .child(
                icon_button("sidebar", "sidebar", tt("Toggle sidebar"), theme)
                    .on_click(cx.listener(|this, _, window, cx| this.toggle_sidebar(window, cx))),
            )
            .when(expanded, |view| {
                view.when(sidebar_only, |view| view.w_full())
                    .when(!sidebar_only, |view| {
                        view.w(px(SIDEBAR_WIDTH))
                            .border_r_1()
                            .border_color(theme.divider)
                    })
                    .pr(px(8.))
                    .gap(px(2.))
                    .child(drag_region())
                    .child(
                        icon_button("back", "left", tt("Back"), theme)
                            .size(14.)
                            .hit_size(26.)
                            .disabled(!self.can_go_back())
                            .on_click(cx.listener(|this, _, window, cx| this.go_back(window, cx))),
                    )
                    .child(
                        icon_button("forward", "right", tt("Forward"), theme)
                            .size(14.)
                            .hit_size(26.)
                            .disabled(!self.can_go_forward())
                            .on_click(
                                cx.listener(|this, _, window, cx| this.go_forward(window, cx)),
                            ),
                    )
            });
        let header = row()
            .debug_selector(|| "header".into())
            .w_full()
            .bg(theme.ground)
            .border_b_1()
            .border_color(theme.line)
            .child(navigation);
        if sidebar_only {
            return header;
        }
        let current = self
            .selected
            .as_deref()
            .and_then(|id| self.sessions.get(id));
        let heading = match current {
            Some(session) => title(session),
            None if self.selected.is_some() => tt("Opening session…"),
            None => tt("New session"),
        };
        header
            .pr(px(16.))
            .child(
                row()
                    .pl(px(if expanded { 16. } else { 6. }))
                    .min_w_0()
                    .gap(px(8.))
                    .child(
                        div()
                            .id("header-title")
                            .min_w_0()
                            .truncate()
                            .text_size(px(14.))
                            .line_height(px(20.))
                            .font_weight(FontWeight::SEMIBOLD)
                            .text_color(theme.strong)
                            .tooltip(tooltip(heading.to_owned()))
                            .child(heading.to_owned()),
                    )
                    .when(current.is_some(), |view| {
                        view.child(
                            icon_button(
                                "session-menu",
                                "down",
                                unavailable(tt("Session menu")),
                                theme,
                            )
                            .hit_size(16.)
                            .size(14.)
                            .disabled(true),
                        )
                    }),
            )
            .child(drag_region())
            .when(current.is_some(), |view| {
                view.child(session_tools(theme, compact))
            })
    }
}
