use gpui::{
    Context, Div, DragMoveEvent, Empty, Focusable, KeyDownEvent, Pixels, Window, div, prelude::*,
    px,
};
use harness_locales::tt;
use harness_session::Catalog;
use harness_ui::{LoaderSize, SANS, Theme, button, column, loading_mark, row};
use harness_wire::harness::agent::v1::SessionInfo;

use super::{Command, Screen, Shell, panes::Pane};

pub(super) const SIDEBAR_WIDTH: f32 = 240.;
pub(super) const MIN_SIDEBAR_WIDTH: f32 = 220.;
pub(super) const MAX_SIDEBAR_WIDTH: f32 = 440.;
const MIN_SESSION_WIDTH: f32 = 320.;
struct SidebarResize;

pub(super) const MIN_CONTENT_WIDTH: f32 = 450.;
const CONTENT_WIDTH: f32 = 790.;
const CONTENT_GUTTER: f32 = 20.;
const HEADER_HEIGHT: f32 = 44.;

pub(super) fn title(session: &SessionInfo) -> &str {
    if session.title.is_empty() {
        tt("session.title.untitled")
    } else {
        &session.title
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Destination {
    Session(Option<String>),
    Page(Pane, Option<String>),
}

// The first entry is the new-session screen. Only commit a history jump once opening succeeds.
pub(super) struct History {
    entries: Vec<Destination>,
    current: usize,
    pending: Option<usize>,
}

impl Default for History {
    fn default() -> Self {
        Self {
            entries: vec![Destination::Session(None)],
            current: 0,
            pending: None,
        }
    }
}

impl History {
    pub(super) fn visit(&mut self, id: Option<&str>) {
        self.record(Destination::Session(id.map(str::to_owned)));
    }

    pub(super) fn page(&mut self, route: Pane, target: Option<String>) {
        self.record(Destination::Page(route, target));
    }

    fn record(&mut self, next: Destination) {
        if let Some(index) = self.pending.take()
            && self.entries[index] == next
        {
            self.current = index;
            return;
        }
        if self.entries[self.current] != next {
            self.current += 1;
            self.entries.truncate(self.current);
            self.entries.push(next);
        }
    }

    fn destination(&self, sessions: &Catalog, direction: isize) -> Option<usize> {
        let mut index = self.current;
        loop {
            index = index.checked_add_signed(direction)?;
            let entry = self.entries.get(index)?;
            if entry != &self.entries[self.current]
                && match entry {
                    Destination::Session(Some(id)) => {
                        sessions.get(id).is_some_and(|info| !info.archived)
                    }
                    _ => true,
                }
            {
                return Some(index);
            }
        }
    }

    pub(super) fn cancel(&mut self) {
        self.pending = None;
    }
}

pub(super) fn narrow(window: &Window) -> bool {
    window.viewport_size().width < px(MIN_SIDEBAR_WIDTH + MIN_SESSION_WIDTH)
}

impl Shell {
    pub(super) fn new_session(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        if self.busy() || (self.selected.is_some() && !self.dispatch(Command::Deselect, cx)) {
            return false;
        }
        self.pending_link = None;
        self.sidebar.close_overlays();
        self.select(None, window, cx);
        self.show_sidebar = false;
        cx.notify();
        true
    }

    pub(super) fn navigate(&mut self, command: Command, cx: &mut Context<Self>) -> bool {
        if self.busy() {
            return false;
        }
        let opening = matches!(command, Command::Open(_));
        if !self.dispatch(command, cx) {
            self.history.cancel();
            return false;
        }
        self.folder.cancel();
        if opening {
            self.pending_link = None;
            self.show_sidebar = false;
        }
        self.navigating = true;
        true
    }

    pub(super) fn can_go_back(&self) -> bool {
        !self.busy() && self.history.destination(&self.sessions, -1).is_some()
    }

    pub(super) fn can_go_forward(&self) -> bool {
        !self.busy() && self.history.destination(&self.sessions, 1).is_some()
    }

    pub(super) fn go_back(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.busy()
            && let Some(index) = self.history.destination(&self.sessions, -1)
        {
            self.visit(index, window, cx);
        }
    }

    pub(super) fn go_forward(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.busy()
            && let Some(index) = self.history.destination(&self.sessions, 1)
        {
            self.visit(index, window, cx);
        }
    }

    pub(super) fn resume_current_session(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.return_to_session(cx);
        self.editor.read(cx).focus_handle(cx).focus(window);
    }

    fn visit(&mut self, index: usize, window: &mut Window, cx: &mut Context<Self>) {
        self.history.pending = Some(index);
        match self.history.entries[index].clone() {
            Destination::Page(route, target) => {
                self.show_pane(route, target, window, cx);
                self.history.cancel();
            }
            Destination::Session(id) if self.page.is_some() && self.selected == id => {
                self.resume_current_session(window, cx);
            }
            Destination::Session(Some(id)) => {
                self.navigate(Command::Open(id), cx);
            }
            Destination::Session(None) => {
                self.new_session(window, cx);
                self.history.cancel();
            }
        }
    }

    pub(super) fn sidebar_visible(&self, window: &Window) -> bool {
        if narrow(window) {
            self.show_sidebar
        } else {
            !self.sidebar_collapsed
        }
    }

    pub(super) fn visible_sidebar_width(&self, window: &Window) -> Pixels {
        if !self.sidebar_visible(window) {
            return px(0.);
        }
        if narrow(window) {
            return window.viewport_size().width;
        }
        self.sidebar_width.clamp(
            px(MIN_SIDEBAR_WIDTH),
            px(MAX_SIDEBAR_WIDTH).min(window.viewport_size().width - px(MIN_SESSION_WIDTH)),
        )
    }

    pub(super) fn toggle_sidebar(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if narrow(window) {
            self.show_sidebar = !self.show_sidebar;
        } else {
            self.sidebar_collapsed = !self.sidebar_collapsed;
            self.show_sidebar = false;
        }
        cx.notify();
    }

    fn sessions(&self, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let visible = self.sidebar_visible(window);
        let frame = column()
            .flex_1()
            .min_h_0()
            .min_w_0()
            .h_full()
            .child(self.header(window, cx).h(px(HEADER_HEIGHT)).flex_none());
        if visible && narrow(window) {
            return frame.child(self.sidebar(window, cx).w_full().flex_1().min_h_0());
        }
        let content = match &self.page {
            Some(page) => page.content(),
            None => self.session_content(window, cx),
        };
        let frame = frame.child(
            row()
                .flex_1()
                .min_h_0()
                .when(visible, |view| {
                    view.child(
                        div()
                            .relative()
                            .w(self.visible_sidebar_width(window))
                            .h_full()
                            .flex_none()
                            .child(self.sidebar(window, cx).w_full())
                            .child(
                                harness_ui::pane::resize_handle("sidebar-resize")
                                    .debug_selector(|| "sidebar-resize".into())
                                    .absolute()
                                    .right(px(-3.))
                                    .top_0()
                                    .on_drag(SidebarResize, |_, _, _, cx| cx.new(|_| Empty))
                                    .on_drag_move(cx.listener(
                                        |this, event: &DragMoveEvent<SidebarResize>, _, cx| {
                                            this.sidebar_width = event.event.position.x.clamp(
                                                px(MIN_SIDEBAR_WIDTH),
                                                px(MAX_SIDEBAR_WIDTH),
                                            );
                                            cx.notify();
                                        },
                                    )),
                            ),
                    )
                })
                .child(content),
        );
        self.pane_workspace(frame, window, cx)
    }

    fn session_content(&self, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let content = column()
            .flex_1()
            .min_w_0()
            .h_full()
            .px(px(CONTENT_GUTTER))
            .overflow_hidden()
            .items_center();
        let body = column()
            .debug_selector(|| "session-content".into())
            .w_full()
            .max_w(px(CONTENT_WIDTH))
            .flex_1()
            .min_h_0();
        let active = self.active.as_ref().and_then(|session| session.read().ok());
        let loading = self.navigating
            || (self.selected.is_some()
                && active
                    .as_ref()
                    .is_none_or(|session| !session.caught_up() && !session.ended()));
        let body = if loading {
            // The transcript reserves space below for the overlaid composer in the web client.
            body.pt(px(21.))
                .pb(px(144.))
                .items_center()
                .justify_center()
                .child(
                    loading_mark("session-loading-mark", LoaderSize::Pane)
                        .debug_selector(|| "session-loading".into()),
                )
        } else if active.is_some() {
            // Browser frames invalidate the shell even when the transcript is unchanged.
            body.child(
                gpui::AnyView::from(self.transcript.clone()).cached(
                    gpui::StyleRefinement::default()
                        .flex_1()
                        .min_h_0()
                        .min_w_0(),
                ),
            )
        } else {
            body.child(
                column()
                    .id("session-start")
                    .flex_1()
                    .min_h_0()
                    .overflow_y_scroll()
                    .child(
                        column()
                            .min_h_full()
                            .justify_center()
                            .items_center()
                            .child(self.start(window, cx)),
                    ),
            )
        };
        let body = body.when(!loading, |body| {
            body.child(self.composer(active.as_deref(), window, cx).flex_none())
        });
        content.child(body)
    }

    fn key_down(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        if self.settings.is_some() {
            return;
        }
        let key = &event.keystroke;
        if matches!(self.screen, Screen::Sessions) {
            if key.modifiers.secondary()
                && key.modifiers.number_of_modifiers() == 1
                && key.key == "f"
            {
                if !event.is_held {
                    self.open_search(crate::search::Scope::All, window, cx);
                }
                cx.stop_propagation();
                return;
            }
            if self.search.is_some() {
                return;
            }
            if self.sidebar_key(event, window, cx) || self.pane_key(event, window, cx) {
                cx.stop_propagation();
                return;
            }
            if key.key == "tab"
                && key.modifiers.shift
                && key.modifiers.number_of_modifiers() == 1
                && self.editor.read(cx).focus_handle(cx).is_focused(window)
                && self.cycle_mode(cx)
            {
                cx.stop_propagation();
                return;
            }
            if key.modifiers.secondary() && key.modifiers.number_of_modifiers() == 1 {
                match key.key.as_str() {
                    "b" => self.toggle_sidebar(window, cx),
                    "[" => self.go_back(window, cx),
                    "]" => self.go_forward(window, cx),
                    _ => return,
                }
                cx.stop_propagation();
                return;
            }
            if key.key == "escape" && self.show_sidebar {
                self.show_sidebar = false;
                self.editor.read(cx).focus_handle(cx).focus(window);
                cx.stop_propagation();
                cx.notify();
                return;
            }
        }
        if key.key == "tab" {
            if key.modifiers.shift {
                window.focus_prev();
            } else {
                window.focus_next();
            }
            cx.stop_propagation();
        }
    }
}

impl Render for Shell {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        #[cfg(test)]
        super::pane::redraw::record_shell_render();
        let theme = Theme::current();

        column()
            .size_full()
            .bg(theme.ground)
            .text_color(theme.text)
            .font_family(SANS)
            .text_size(px(13.))
            .line_height(px(19.5))
            .on_action(
                cx.listener(|this, action: &harness_intents::ShowActivity, window, cx| {
                    if this.selected.as_deref() != Some(action.session_id.as_str()) {
                        return;
                    }
                    if action.agents {
                        this.open_pane(super::panes::Pane::Agents, window, cx);
                    }
                    if action.tasks {
                        this.open_pane(super::panes::Pane::Tasks, window, cx);
                    }
                }),
            )
            .on_key_down(cx.listener(Self::key_down))
            .children(self.export_status(cx))
            .when_some(
                self.error
                    .as_ref()
                    .filter(|_| matches!(self.screen, Screen::Sessions)),
                |view, error| {
                    view.child(
                        row()
                            .p_2()
                            .gap_2()
                            .child(div().flex_1().text_color(theme.bad).child(error.clone()))
                            .child(button("dismiss", tt("common.action.dismiss")).on_click(
                                cx.listener(|this, _, _, cx| {
                                    this.error = None;
                                    cx.notify();
                                }),
                            )),
                    )
                },
            )
            .child(match self.screen {
                Screen::Sessions => self.sessions(window, cx),
                _ => self.connection(cx),
            })
            .children(self.settings_dialog(cx))
            .children(self.directory_dialog(cx))
            .when_some(self.search.clone(), |view, search| view.child(search))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pages_and_session_drafts_share_navigation_without_faking_session_ids() {
        let mut history = History::default();
        history.page(Pane::Artifacts, None);
        history.page(Pane::Artifacts, None);
        history.page(Pane::Extensions, Some("plugins".into()));
        assert_eq!(history.destination(&Catalog::default(), -1), Some(1));
        history.pending = Some(1);
        history.page(Pane::Artifacts, None);
        assert_eq!(history.destination(&Catalog::default(), -1), Some(0));
        assert_eq!(history.destination(&Catalog::default(), 1), Some(2));
        history.visit(None);
        assert_eq!(history.destination(&Catalog::default(), 1), None);
    }

    #[test]
    fn navigation_skips_archived_sessions_and_duplicate_destinations() {
        let sessions = Catalog::new(vec![
            SessionInfo {
                id: "A".into(),
                ..Default::default()
            },
            SessionInfo {
                id: "B".into(),
                archived: true,
                ..Default::default()
            },
        ]);
        let mut history = History::default();
        history.visit(Some("A"));
        history.visit(Some("B"));
        history.visit(None);
        assert_eq!(history.destination(&sessions, -1), Some(1));
        history.current = 1;
        assert_eq!(history.destination(&sessions, 1), Some(3));
        history.current = 0;
        assert_eq!(history.destination(&sessions, -1), None);
    }

    #[test]
    fn failed_navigation_preserves_history_and_new_paths_replace_forward_entries() {
        let mut history = History::default();
        history.visit(Some("A"));
        history.visit(Some("A"));
        history.visit(Some("B"));
        history.pending = Some(1);
        history.cancel();
        assert_eq!(history.current, 2);
        history.pending = Some(1);
        history.visit(Some("A"));
        assert_eq!(history.current, 1);
        history.visit(None);
        assert_eq!(
            history.entries,
            [None, Some("A".into()), None].map(Destination::Session)
        );
    }
}
