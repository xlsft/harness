use gpui::{
    Context, Div, FontWeight, MouseButton, Stateful, Window, WindowControlArea, div, prelude::*, px,
};
use harness_locales::tt;
use harness_ui::{LoaderSize, Theme, icon, icon_button, loading_mark, menu, row, tooltip};

use super::{Shell, navigation::narrow, panes::Pane, sidebar::Location};

const TRAFFIC_LIGHT_INSET: f32 = 84.;
const COMPACT_HEADER_WIDTH: f32 = 640.;

pub(super) fn drag_region() -> Div {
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
    pub(crate) fn title_button(&self, heading: &str) -> Stateful<Div> {
        let theme = Theme::current();
        row()
            .id("header-title")
            .debug_selector(|| "header-session-actions".into())
            .min_w_0()
            .gap(px(8.))
            .p(px(4.))
            .rounded(px(6.))
            .hover(|style| style.bg(theme.hover))
            .tooltip(tooltip(heading.to_owned()))
            .child(
                div()
                    .min_w_0()
                    .truncate()
                    .text_size(px(14.))
                    .line_height(px(20.))
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.strong)
                    .child(heading.to_owned()),
            )
            .when_else(
                self.busy(),
                |button| button.child(loading_mark("session-title-busy", LoaderSize::Inline)),
                |button| button.child(icon("down", 15., theme.muted)),
            )
    }

    fn session_tools(&self, compact: bool, cx: &Context<Self>) -> Div {
        let theme = Theme::current();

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
                                icon_button(("tool", pane as usize), pane.icon(), pane.title())
                                    .selected(self.panes.active() == Some(pane))
                                    .disabled(!self.pane_available(pane))
                                    .on_click(cx.listener(move |this, _, window, cx| {
                                        this.toggle_pane(pane, window, cx)
                                    })),
                            )
                    }),
            )
            .child(
                menu("session-tools", more).items(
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

    pub(super) fn header(&self, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let expanded = self.sidebar_visible(window);
        let sidebar_only = expanded && narrow(window);
        let left = if cfg!(target_os = "macos") && !window.is_fullscreen() {
            TRAFFIC_LIGHT_INSET
        } else {
            12.
        };
        let compact = self.session_width(window) < px(COMPACT_HEADER_WIDTH);
        let navigation = row()
            .flex_none()
            .h_full()
            .pl(px(left))
            .child(
                icon_button("sidebar", "sidebar", tt("session.header.toggleSidebar"))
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
                        icon_button("back", "left", tt("common.action.back"))
                            .size(14.)
                            .hit_size(26.)
                            .disabled(!self.can_go_back())
                            .on_click(cx.listener(|this, _, window, cx| this.go_back(window, cx))),
                    )
                    .child(
                        icon_button("forward", "right", tt("common.action.forward"))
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
            .filter(|_| self.page.is_none() && !self.navigating)
            .and_then(|id| self.sessions.get(id));
        let heading = if let Some(page) = &self.page {
            page.route.title()
        } else if self.navigating || self.selected.is_some() {
            ""
        } else {
            tt("session.action.create")
        };
        let label = row()
            .pl(px(if expanded { 16. } else { 6. }))
            .min_w_0()
            .gap(px(8.));
        let label = if let Some(editor) =
            current.and_then(|info| self.rename_row(info, Location::Header, cx))
        {
            label.child(editor.w(px(260.)).min_w_0())
        } else if let Some(info) = current {
            label.child(self.session_actions(info, Location::Header, cx))
        } else {
            label.child(
                div()
                    .id("header-title")
                    .min_w_0()
                    .truncate()
                    .text_size(px(13.5))
                    .line_height(px(20.))
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.strong)
                    .child(heading.to_owned()),
            )
        };
        header
            .pr(px(16.))
            .child(label)
            .child(drag_region())
            .when(current.is_some(), |view| {
                view.child(self.session_tools(compact, cx))
            })
    }
}
