use gpui::{Context, Div, FontWeight, MouseButton, Window, WindowControlArea, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, icon, icon_button, menu, row, tooltip};

use super::{
    Shell,
    navigation::{narrow, title},
    panes::Pane,
    sidebar::Location,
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

impl Shell {
    fn session_tools(&self, theme: Theme, compact: bool, cx: &Context<Self>) -> Div {
        let buttons = [
            Pane::Tasks,
            Pane::Terminal,
            Pane::Browser,
            Pane::Files,
            Pane::Changes,
        ];
        let visible = |pane: Pane| !compact || matches!(pane, Pane::Tasks | Pane::Terminal);
        let more = row()
            .id("session-tools-more")
            .size(px(28.))
            .justify_center()
            .tooltip(tooltip(tt("session.header.moreTools")))
            .child(icon("more", 15., theme.muted));
        row()
            .gap(px(6.))
            .flex_none()
            .children(
                buttons
                    .iter()
                    .copied()
                    .filter(|pane| visible(*pane))
                    .map(|pane| {
                        div()
                            .debug_selector(move || format!("tool-{pane:?}"))
                            .child(
                                icon_button(
                                    ("tool", pane as usize),
                                    pane.icon(),
                                    pane.title(),
                                    theme,
                                )
                                .selected(self.panes.active() == Some(pane))
                                .disabled(!self.pane_available(pane))
                                .on_click(cx.listener(
                                    move |this, _, window, cx| this.toggle_pane(pane, window, cx),
                                )),
                            )
                    }),
            )
            .child(
                menu("session-tools", more, theme).items(
                    Pane::ALL
                        .iter()
                        .copied()
                        .filter(|pane| {
                            pane.session() && !(visible(*pane) && buttons.contains(pane))
                        })
                        .map(|pane| self.pane_item(pane, cx)),
                ),
            )
    }

    pub(super) fn header(&self, theme: Theme, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let expanded = self.sidebar_visible(window);
        let sidebar_only = expanded && narrow(window);
        let left = if cfg!(target_os = "macos") && !window.is_fullscreen() {
            TRAFFIC_LIGHT_INSET
        } else {
            12.
        };
        let compact = window.viewport_size().width
            < px(COMPACT_HEADER_WIDTH) + self.visible_sidebar_width(window);
        let navigation = row()
            .flex_none()
            .h_full()
            .pl(px(left))
            .child(
                icon_button(
                    "sidebar",
                    "sidebar",
                    tt("session.header.toggleSidebar"),
                    theme,
                )
                .on_click(cx.listener(|this, _, window, cx| this.toggle_sidebar(window, cx))),
            )
            .when(expanded, |view| {
                view.when(sidebar_only, |view| view.w_full())
                    .when(!sidebar_only, |view| {
                        view.w(self.visible_sidebar_width(window))
                            .border_r_1()
                            .border_color(theme.divider)
                    })
                    .pr(px(8.))
                    .gap(px(2.))
                    .child(drag_region())
                    .child(
                        icon_button("back", "left", tt("common.action.back"), theme)
                            .size(14.)
                            .hit_size(26.)
                            .disabled(!self.can_go_back())
                            .on_click(cx.listener(|this, _, window, cx| this.go_back(window, cx))),
                    )
                    .child(
                        icon_button("forward", "right", tt("common.action.forward"), theme)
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
            None if self.selected.is_some() => tt("session.status.opening"),
            None => tt("session.action.create"),
        };
        let label = row()
            .pl(px(if expanded { 16. } else { 6. }))
            .min_w_0()
            .gap(px(8.));
        let label = if let Some(editor) =
            current.and_then(|info| self.rename_row(info, Location::Header, theme, cx))
        {
            label.child(editor.w(px(260.)).min_w_0())
        } else {
            label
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
                .when_some(current, |view, info| {
                    view.child(self.session_actions(info, Location::Header, theme, cx))
                })
        };
        header
            .pr(px(16.))
            .child(label)
            .child(drag_region())
            .when(current.is_some(), |view| {
                view.child(self.session_tools(theme, compact, cx))
            })
    }
}
