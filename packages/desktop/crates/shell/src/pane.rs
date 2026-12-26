//! The window owns the split, not the views that run inside it.

mod show;

use std::collections::HashMap;

use gpui::{
    AnyView, App, Context, Div, DragMoveEvent, Empty, FocusHandle, Focusable, KeyDownEvent, Pixels,
    Window, div, prelude::*, px,
};

use harness_locales::tt;
use harness_ui::{Theme, column, icon_button, pane, row};
use harness_wire::harness::agent::v1::{SessionFeature, SessionInfo};

use super::{
    Screen, Shell,
    navigation::MIN_CONTENT_WIDTH,
    panes::{Pane, PaneContext},
};

pub(super) const MIN_PANE_WIDTH: f32 = 320.;
const HANDLE: f32 = 6.;

#[derive(Default)]
struct Layout {
    tabs: Vec<Pane>,
    active: Option<Pane>,
}

impl Layout {
    fn show(&mut self, pane: Pane) {
        if !self.tabs.contains(&pane) {
            self.tabs.push(pane);
        }
        self.active = Some(pane);
    }

    fn close(&mut self, pane: Pane) {
        let Some(index) = self.tabs.iter().position(|tab| *tab == pane) else {
            return;
        };
        self.tabs.remove(index);
        if self.active == Some(pane) {
            self.active = self.tabs.get(index).or_else(|| self.tabs.last()).copied();
        }
    }

    fn width(&self, available: Pixels, widths: &HashMap<Pane, Pixels>) -> Option<Pixels> {
        let maximum = available - px(MIN_CONTENT_WIDTH + HANDLE);
        if maximum < px(MIN_PANE_WIDTH) {
            return None;
        }
        let active = self.active?;
        let default = match active {
            Pane::Files | Pane::Artifacts | Pane::Settings => px(640.),
            _ => px(600.),
        };
        Some(
            widths
                .get(&active)
                .copied()
                .unwrap_or(default)
                .clamp(px(MIN_PANE_WIDTH), maximum),
        )
    }
}

pub(super) struct Host {
    layout: Layout,
    requests: show::Requests,
    saved: HashMap<String, Layout>,
    views: HashMap<Pane, AnyView>,
    pub(crate) widths: HashMap<Pane, Pixels>,
    expanded: bool,
    focus: FocusHandle,
}

impl Host {
    pub(super) fn new(cx: &mut App) -> Self {
        Self {
            layout: Layout::default(),
            requests: show::Requests::default(),
            saved: HashMap::new(),
            views: HashMap::new(),
            widths: HashMap::new(),
            expanded: false,
            focus: cx.focus_handle(),
        }
    }

    // Keep only layout metadata for background sessions. Dropping the views ends their tasks.
    pub(super) fn switch(&mut self, from: Option<&str>, to: Option<&str>) {
        self.requests.switch();
        self.views.clear();
        self.expanded = false;
        if let Some(from) = from {
            self.saved
                .insert(from.to_owned(), std::mem::take(&mut self.layout));
        }
        self.layout = to.and_then(|id| self.saved.remove(id)).unwrap_or_default();
    }

    pub(super) fn active(&self) -> Option<Pane> {
        self.layout.active
    }

    fn dismiss(&mut self, pane: Pane) {
        self.views.remove(&pane);
        self.layout.close(pane);
        if self.active().is_none() {
            self.expanded = false;
        }
    }

    pub(super) fn clear(&mut self) {
        self.requests = show::Requests::default();
        self.saved.clear();
        self.switch(None, None);
    }
}

pub(super) fn available(pane: Pane, info: &SessionInfo) -> bool {
    // The relay offers task, subagent and checkpoint queries. Tools can still show slash commands.
    if info.remote
        && (!info.remote_controllable
            || !matches!(
                pane,
                Pane::Tasks | Pane::Agents | Pane::Checkpoints | Pane::Tools
            ))
    {
        return false;
    }
    let feature = match pane {
        Pane::Tasks => SessionFeature::BackgroundTasks,
        Pane::Agents => SessionFeature::SubSessions,
        Pane::SideChats => SessionFeature::SideChat,
        Pane::Context => SessionFeature::ContextBreakdown,
        Pane::Checkpoints => SessionFeature::Rewind,
        _ => return true,
    };
    !info
        .unsupported_features()
        .any(|unsupported| unsupported == feature)
}

struct Resize;

impl Shell {
    pub(super) fn pane_item(&self, pane: Pane, cx: &Context<Self>) -> harness_ui::MenuItem {
        harness_ui::menu_item(pane.title())
            .icon(pane.icon())
            .selected(self.panes.active() == Some(pane))
            .disabled(!self.pane_available(pane))
            .on_click(cx.listener(move |this, _, window, cx| this.toggle_pane(pane, window, cx)))
    }

    pub(super) fn pane_available(&self, pane: Pane) -> bool {
        if !matches!(self.screen, Screen::Sessions) || self.navigating {
            return false;
        }
        if !pane.uses_session() || (!pane.session() && self.selected.is_none()) {
            return true;
        }
        self.active.as_ref().is_some_and(|active| {
            active.read().is_ok_and(|session| {
                session.caught_up()
                    && !session.ended()
                    && session.info().is_some_and(|info| available(pane, info))
            })
        })
    }

    fn mount_pane(
        &mut self,
        pane: Pane,
        section: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if section.is_none() && self.panes.views.contains_key(&pane) {
            return;
        }
        let session = if pane.uses_session() {
            self.active.clone()
        } else {
            None
        };
        let context = PaneContext {
            shell: cx.weak_entity(),
            service: self.service(),
            session_id: if pane.uses_session() {
                self.selected.clone().unwrap_or_default()
            } else {
                String::new()
            },
            session,
            section,
        };
        self.panes
            .views
            .insert(pane, pane.open(context, window, cx));
    }

    pub(super) fn sync_pane(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.pane_available(Pane::Terminal)
            && let Some(id) = self.active.as_ref().and_then(|session| {
                let session = session.read().ok()?;
                if session.info()?.remote {
                    return None;
                }
                self.panes
                    .requests
                    .take(session.log_id(), session.events())
                    .map(|request| request.terminal_id.clone())
            })
        {
            self.open_pane(Pane::Terminal, window, cx);
            if let Some(view) = self.panes.views.get(&Pane::Terminal) {
                super::panes::reveal_terminal(view, id, window, cx);
            }
        }
        for pane in self.panes.layout.tabs.clone() {
            if !self.pane_available(pane) {
                continue;
            }
            self.mount_pane(pane, None, window, cx);
            if pane.uses_session()
                && let Some(view) = self.panes.views.get(&pane)
            {
                App::notify(cx, view.entity_id());
            }
        }
    }

    pub(super) fn show_pane(
        &mut self,
        pane: Pane,
        section: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if !self.pane_available(pane) {
            return;
        }
        self.show_sidebar = false;
        self.sidebar.close_overlays();
        self.panes.layout.show(pane);
        self.panes.focus.focus(window);
        self.mount_pane(pane, section, window, cx);
        cx.notify();
    }

    pub(super) fn open_pane(&mut self, pane: Pane, window: &mut Window, cx: &mut Context<Self>) {
        self.show_pane(pane, None, window, cx);
    }

    pub(super) fn open_target(
        &mut self,
        pane: Pane,
        target: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        // Each destination validates its own target against the current session's listings.
        let target = (!target.is_empty()).then(|| target.to_owned());
        self.show_pane(pane, target, window, cx);
    }

    pub(super) fn quote_side_chat(
        &mut self,
        text: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let pane = Pane::SideChats;
        if self.busy() || !self.pane_available(pane) {
            return;
        }
        self.open_pane(pane, window, cx);
        if let Some(view) = self.panes.views.get(&pane) {
            super::panes::append_quote(view, text, window, cx);
        }
    }

    pub(super) fn open_settings(
        &mut self,
        section: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let pane = section
            .as_deref()
            .map(Pane::settings)
            .unwrap_or(Pane::Settings);
        self.show_pane(pane, section, window, cx);
    }

    pub(super) fn close_pane_source(
        &mut self,
        pane: Pane,
        source: gpui::EntityId,
        cx: &mut Context<Self>,
    ) {
        // A late completion must neither close a replacement view nor steal keyboard focus.
        if self
            .panes
            .views
            .get(&pane)
            .is_some_and(|view| view.entity_id() == source)
        {
            self.panes.dismiss(pane);
            cx.notify();
        }
    }

    fn close_pane(&mut self, pane: Pane, window: &mut Window, cx: &mut Context<Self>) {
        self.panes.dismiss(pane);
        if let Some(next) = self.panes.active() {
            self.open_pane(next, window, cx);
        } else {
            self.editor.read(cx).focus_handle(cx).focus(window);
        }
        cx.notify();
    }

    pub(super) fn toggle_pane(&mut self, pane: Pane, window: &mut Window, cx: &mut Context<Self>) {
        if self.panes.active() == Some(pane) {
            self.close_pane(pane, window, cx);
        } else {
            self.open_pane(pane, window, cx);
        }
    }

    pub(super) fn pane_key(
        &mut self,
        event: &KeyDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> bool {
        let key = &event.keystroke;
        if key.key == "escape" && self.panes.expanded {
            self.panes.expanded = false;
            cx.notify();
            return true;
        }
        if !key.modifiers.secondary()
            || key.modifiers.number_of_modifiers() != 1 + u8::from(key.modifiers.shift)
        {
            return false;
        }
        let pane = match (key.key.as_str(), key.modifiers.shift) {
            (",", false) => Pane::Settings,
            ("j", false) => Pane::Terminal,
            (";", false) => Pane::SideChats,
            ("b", true) => Pane::Browser,
            ("e", true) => Pane::Files,
            _ => return false,
        };
        if !self.pane_available(pane) {
            return false;
        }
        self.toggle_pane(pane, window, cx);
        true
    }

    pub(super) fn pane_workspace(
        &self,
        content: Div,
        theme: Theme,
        window: &Window,
        cx: &Context<Self>,
    ) -> Div {
        let Some(active) = self.panes.active() else {
            return content;
        };
        let Some(view) = self.panes.views.get(&active) else {
            return content;
        };
        let available = window.viewport_size().width - self.visible_sidebar_width(window);
        let width = self.panes.layout.width(available, &self.panes.widths);
        let expanded = self.panes.expanded;
        let tabs = &self.panes.layout.tabs;
        let header = pane::header(active.title(), theme)
            .when(width.is_some(), |header| {
                header.child(
                    icon_button(
                        "expand-pane",
                        if expanded { "arrow-left" } else { "full" },
                        if expanded {
                            tt("workspace.pane.restore")
                        } else {
                            tt("workspace.pane.expand")
                        },
                        theme,
                    )
                    .on_click(cx.listener(|this, _, window, cx| {
                        this.panes.expanded = !this.panes.expanded;
                        this.panes.focus.focus(window);
                        cx.notify();
                    })),
                )
            })
            .child(
                icon_button("close-pane", "x", tt("workspace.pane.close"), theme).on_click(
                    cx.listener(move |this, _, window, cx| this.close_pane(active, window, cx)),
                ),
            );
        let panel = column()
            .debug_selector(|| "pane-host".into())
            .track_focus(&self.panes.focus)
            .h_full()
            .min_w_0()
            .min_h_0()
            .overflow_hidden()
            .bg(theme.ground)
            .child(header)
            .when(tabs.len() > 1, |panel| {
                panel.child(
                    row()
                        .id("pane-tabs")
                        .h(px(34.))
                        .flex_none()
                        .w_full()
                        .overflow_x_scroll()
                        .gap_1()
                        .px_2()
                        .py_1()
                        .border_b_1()
                        .border_color(theme.line)
                        .children(tabs.iter().copied().map(|pane| {
                            pane::tab(
                                ("pane-tab", pane as usize),
                                pane.title(),
                                active == pane,
                                theme,
                            )
                            .debug_selector(move || format!("pane-tab-{}", pane.id()))
                            .on_click(cx.listener(
                                move |this, _, window, cx| this.open_pane(pane, window, cx),
                            ))
                        })),
                )
            })
            .child(div().flex_1().min_h_0().w_full().child(view.clone()));
        let Some(width) = width.filter(|_| !expanded) else {
            return panel.flex_1();
        };
        row()
            .flex_1()
            .min_w_0()
            .h_full()
            .child(content)
            .child(
                pane::resize_handle("pane-resize", theme)
                    .debug_selector(|| "pane-resize".into())
                    .on_drag(Resize, |_, _, _, cx| cx.new(|_| Empty))
                    .on_drag_move(cx.listener(
                        move |this, event: &DragMoveEvent<Resize>, window, cx| {
                            let next = window.viewport_size().width
                                - event.event.position.x
                                - px(HANDLE / 2.);
                            this.panes.widths.insert(
                                active,
                                next.clamp(
                                    px(MIN_PANE_WIDTH),
                                    available - px(MIN_CONTENT_WIDTH + HANDLE),
                                ),
                            );
                            cx.notify();
                        },
                    )),
            )
            .child(panel.w(width).flex_none())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_features_and_relay_scope_gate_the_same_routes() {
        let info = SessionInfo {
            remote: true,
            remote_controllable: true,
            unsupported_features: vec![SessionFeature::BackgroundTasks as i32],
            ..Default::default()
        };
        assert!(!available(Pane::Tasks, &info));
        assert!(!available(Pane::Hooks, &info));
        assert!(!available(Pane::SideChats, &info));
        assert!(available(Pane::Tools, &info));
        assert!(available(Pane::Agents, &info));
        assert!(available(Pane::Checkpoints, &info));
        let offline = SessionInfo {
            remote_controllable: false,
            ..info
        };
        assert!(!available(Pane::Agents, &offline));
    }

    #[test]
    fn reopening_selects_the_existing_tab_and_closing_selects_a_neighbor() {
        let mut layout = Layout::default();
        for pane in [Pane::Tasks, Pane::Files, Pane::Changes, Pane::Files] {
            layout.show(pane);
        }
        assert_eq!(layout.tabs, [Pane::Tasks, Pane::Files, Pane::Changes]);
        layout.close(Pane::Files);
        assert_eq!(layout.active, Some(Pane::Changes));
        layout.close(Pane::Changes);
        assert_eq!(layout.active, Some(Pane::Tasks));
        layout.close(Pane::Tasks);
        assert!(layout.active.is_none());
    }

    #[test]
    fn split_respects_both_minima_without_forgetting_the_preferred_width() {
        let mut layout = Layout::default();
        layout.show(Pane::Files);
        let widths = HashMap::from([(Pane::Files, px(720.))]);
        assert_eq!(layout.width(px(900.), &widths), Some(px(444.)));
        assert_eq!(layout.width(px(640.), &widths), None);
        assert_eq!(layout.width(px(1300.), &widths), Some(px(720.)));
    }
}
