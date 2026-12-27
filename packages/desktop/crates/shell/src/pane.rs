//! The window owns the split, not the views that run inside it.

#[cfg(test)]
#[path = "pane/test/fixtures/redraw.rs"]
pub(super) mod redraw;
mod shortcuts;
mod show;
mod split;
mod storage;
mod tree;
pub(super) use storage::Sessions;
use tree::{Region, Tree};

use std::collections::{HashMap, HashSet};

use gpui::{
    AnyView, App, Context, Div, DragMoveEvent, Empty, FocusHandle, Focusable, Pixels, Window, div,
    prelude::*, px,
};

use harness_session::Session;
use harness_ui::{Theme, column, row};
use harness_wire::harness::agent::v1::{SessionFeature, SessionInfo};

use super::{
    Screen, Shell,
    navigation::MIN_SESSION_WIDTH,
    panes::{Pane, PaneContext},
};

pub(super) const MIN_PANE_WIDTH: f32 = 320.;
const HANDLE: f32 = 1.;
const MIN_SHARE: f32 = 0.08;
const ESTIMATED_SIDEBAR: f32 = 260.;

#[derive(Clone, Copy)]
struct Workspace {
    window: Pixels,
    available: Pixels,
}

impl Workspace {
    fn new(shell: &Shell, window: &Window) -> Self {
        let width = window.viewport_size().width;
        Self {
            window: width,
            available: width - shell.visible_sidebar_width(window),
        }
    }

    fn clamp(self, preferred: Pixels) -> Option<Pixels> {
        let usable = self.available - px(HANDLE);
        let minimum = usable * MIN_SHARE;
        let maximum = usable - px(MIN_SESSION_WIDTH);
        (minimum <= maximum).then(|| preferred.clamp(minimum, maximum))
    }

    fn initial(self, nominal: f32) -> Pixels {
        // The dashboard seeds its percentage using a fixed sidebar estimate, even when resized.
        let share =
            (nominal / (f32::from(self.window) - ESTIMATED_SIDEBAR).max(1.)).clamp(0.12, 0.70);
        (self.available - px(HANDLE)) * share
    }
}

#[cfg(test)]
impl From<Pixels> for Workspace {
    fn from(available: Pixels) -> Self {
        Self {
            window: available + px(ESTIMATED_SIDEBAR),
            available,
        }
    }
}

struct VisiblePanes<'a> {
    active: Pane,
    width: Option<Pixels>,
    expanded: bool,
    split: Option<&'a Tree>,
}

#[derive(Default)]
struct Layout {
    tree: Option<Tree>,
    expanded: HashSet<Pane>,
    active: Option<Pane>,
}

impl Layout {
    fn tabs(&self) -> Vec<Pane> {
        let mut tabs = Vec::new();
        if let Some(tree) = &self.tree {
            tree.collect(&mut tabs);
        }
        tabs
    }

    fn show(
        &mut self,
        pane: Pane,
        workspace: impl Into<Workspace>,
        widths: &HashMap<Pane, Pixels>,
    ) {
        let workspace = workspace.into();
        let area = self.width(workspace, widths).unwrap_or(workspace.available);
        self.active = Some(pane);
        if !self.tabs().contains(&pane) {
            if pane == Pane::Attempts {
                self.expanded.insert(pane);
            }
            self.tree = Some(match self.tree.take() {
                Some(tree) => tree.append(pane, area),
                None => Tree::Leaf(pane),
            });
        }
    }

    fn close(&mut self, pane: Pane) {
        let mut tabs = self.tabs();
        let Some(index) = tabs.iter().position(|id| *id == pane) else {
            return;
        };
        self.expanded.remove(&pane);
        tabs.remove(index);
        self.tree = self.tree.take().and_then(|tree| tree.remove(pane));
        if self.active == Some(pane) {
            self.active = tabs.get(index).or_else(|| tabs.last()).copied();
        }
    }

    fn place(&mut self, source: Pane, target: Pane, region: Region) {
        let tabs = self.tabs();
        if source == target || !tabs.contains(&source) || !tabs.contains(&target) {
            return;
        }
        self.tree = self
            .tree
            .take()
            .map(|tree| tree.place(source, target, region));
    }

    fn width(&self, workspace: Workspace, widths: &HashMap<Pane, Pixels>) -> Option<Pixels> {
        let active = self.active?;
        let nominal = match active {
            Pane::Files | Pane::Artifacts => 640.,
            Pane::Simulator => 480.,
            _ => 600.,
        };
        workspace.clamp(
            widths
                .get(&active)
                .copied()
                .unwrap_or_else(|| workspace.initial(nominal)),
        )
    }
}

pub(super) struct Host {
    layout: Layout,
    requests: show::Requests,
    saved: HashMap<String, Layout>,
    pub(super) sessions: Sessions,
    views: HashMap<Pane, AnyView>,
    pub(super) review_outbox: Option<gpui::Entity<super::panes::ReviewOutbox>>,
    pub(crate) widths: HashMap<Pane, Pixels>,
    focus: FocusHandle,
}

impl Host {
    pub(super) fn new(cx: &mut App) -> Self {
        Self {
            layout: Layout::default(),
            requests: show::Requests::default(),
            saved: HashMap::new(),
            sessions: Sessions::default(),
            views: HashMap::new(),
            review_outbox: None,
            widths: HashMap::new(),
            focus: cx.focus_handle(),
        }
    }

    // Keep only layout metadata for background sessions. Dropping the views ends their tasks.
    pub(super) fn switch(
        &mut self,
        from: Option<&str>,
        to: Option<&str>,
        scope: Option<crate::scope::AccountScope>,
    ) {
        self.requests.switch();
        self.views.clear();
        self.review_outbox = None;
        if let Some(from) = from {
            self.layout.save(&mut self.sessions, scope, from);
            self.saved
                .insert(from.to_owned(), std::mem::take(&mut self.layout));
        }
        self.layout = to
            .and_then(|id| self.saved.remove(id).or_else(|| self.recall(id, scope)))
            .unwrap_or_default();
    }

    pub(super) fn active(&self) -> Option<Pane> {
        self.layout.active
    }

    pub(super) fn is_open(&self, pane: Pane) -> bool {
        self.views.contains_key(&pane)
    }

    fn dismiss(&mut self, pane: Pane) {
        self.views.remove(&pane);
        self.layout.close(pane);
    }

    fn reconcile(&mut self, session: &Session) {
        // A replay may temporarily lack metadata. Only authoritative denials remove layout entries.
        for pane in self.layout.tabs() {
            if pane.uses_session() && access(pane, session) == Access::Denied {
                self.dismiss(pane);
            }
        }
    }

    pub(super) fn clear(&mut self) {
        self.requests = show::Requests::default();
        self.saved.clear();
        self.switch(None, None, None);
    }
}

pub(super) fn available(pane: Pane, info: &SessionInfo) -> bool {
    // Changes can reconstruct edits from the local transcript even on a read-only relay.
    if pane == Pane::Changes {
        return true;
    }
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

#[derive(PartialEq, Eq)]
enum Access {
    Pending,
    Allowed,
    Denied,
}

fn access(pane: Pane, session: &Session) -> Access {
    if session.ended() {
        return Access::Denied;
    }
    let Some(info) = session.info().filter(|_| session.caught_up()) else {
        return Access::Pending;
    };
    if available(pane, info) {
        Access::Allowed
    } else {
        Access::Denied
    }
}

struct Resize;

impl Shell {
    pub(super) fn pane_item(&self, pane: Pane, cx: &Context<Self>) -> harness_ui::MenuItem {
        harness_ui::menu_item(pane.title())
            .icon(pane.icon())
            .selected(
                self.current_destination() == Some(pane)
                    || (self.page.is_none() && self.panes.is_open(pane)),
            )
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
            active
                .read()
                .is_ok_and(|session| access(pane, &session) == Access::Allowed)
        })
    }

    pub(super) fn pane_context(
        &self,
        uses_session: bool,
        section: Option<String>,
        cx: &Context<Self>,
    ) -> PaneContext {
        let session = if uses_session {
            self.active.clone()
        } else {
            None
        };
        PaneContext {
            shell: cx.weak_entity(),
            service: self.service(),
            session_id: if uses_session {
                self.selected.clone().unwrap_or_default()
            } else {
                String::new()
            },
            session,
            section,
        }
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
        let context = self.pane_context(pane.uses_session(), section, cx);
        self.panes
            .views
            .insert(pane, pane.open(context, window, cx));
    }

    pub(super) fn sync_pane(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(active) = &self.active
            && let Ok(session) = active.read()
        {
            self.panes.reconcile(&session);
        }
        if let Some(page) = &self.page {
            if page.route.uses_session() {
                App::notify(cx, page.view.entity_id());
            }
        } else {
            self.show_requested(window, cx);
        }
        for pane in self.panes.layout.tabs() {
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
        if pane.is_page() {
            self.show_page(pane, section, window, cx);
            return;
        }
        if self.page.as_ref().is_some_and(|page| !page.shows(pane)) {
            self.return_to_session(cx);
        }
        let workspace = Workspace::new(self, window);
        self.panes.layout.show(pane, workspace, &self.panes.widths);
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

    pub(super) fn close_pane_source(
        &mut self,
        pane: Pane,
        source: gpui::EntityId,
        cx: &mut Context<Self>,
    ) {
        if self
            .page
            .as_ref()
            .is_some_and(|page| page.route == pane && page.view.entity_id() == source)
        {
            self.return_to_session(cx);
            return;
        }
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
        if let Some(page) = &self.page {
            page.focus(window);
        } else if let Some(next) = self.panes.active() {
            self.open_pane(next, window, cx);
        } else {
            self.editor.read(cx).focus_handle(cx).focus(window);
        }
        cx.notify();
    }

    pub(super) fn toggle_pane(&mut self, pane: Pane, window: &mut Window, cx: &mut Context<Self>) {
        if self.page.is_none() && self.panes.is_open(pane) {
            self.close_pane(pane, window, cx);
        } else {
            self.open_pane(pane, window, cx);
        }
    }

    pub(super) fn session_width(&self, window: &Window) -> Pixels {
        let workspace = Workspace::new(self, window);
        match self.panes.layout.width(workspace, &self.panes.widths) {
            Some(pane) => workspace.available - pane - px(HANDLE),
            None => workspace.available,
        }
    }

    fn visible_panes(&self, window: &Window) -> Option<VisiblePanes<'_>> {
        let active = self.panes.active()?;
        if !self.panes.views.contains_key(&active)
            || self.page.as_ref().is_some_and(|page| !page.shows(active))
        {
            return None;
        }
        let workspace = Workspace::new(self, window);
        let width = self.panes.layout.width(workspace, &self.panes.widths);
        let expanded = self.panes.layout.expanded.contains(&active);
        let split = self
            .panes
            .layout
            .tree
            .as_ref()
            .filter(|_| self.page.is_none() && !expanded && width.is_some());
        Some(VisiblePanes {
            active,
            width,
            expanded,
            split,
        })
    }

    pub(super) fn pane_visible(&self, pane: Pane, source: gpui::EntityId, window: &Window) -> bool {
        matches!(self.screen, Screen::Sessions)
            && !(self.sidebar_visible(window) && super::navigation::narrow(window))
            && self.settings.is_none()
            && self.search.is_none()
            && self
                .panes
                .views
                .get(&pane)
                .is_some_and(|view| view.entity_id() == source)
            && self
                .visible_panes(window)
                .is_some_and(|visible| visible.active == pane || visible.split.is_some())
    }

    pub(super) fn pane_workspace(&self, content: Div, window: &Window, cx: &Context<Self>) -> Div {
        let theme = Theme::current();
        let Some(VisiblePanes {
            active,
            width,
            expanded,
            split,
        }) = self.visible_panes(window)
        else {
            return content;
        };
        let body = match split {
            Some(tree) => self.pane_tree(tree, 1, cx),
            None => self.pane_leaf(active, cx),
        };
        let panel = column()
            .debug_selector(|| "pane-host".into())
            .track_focus(&self.panes.focus)
            .h_full()
            .min_w_0()
            .min_h_0()
            .overflow_hidden()
            .bg(theme.ground)
            .when(expanded, |panel| panel.child(self.full_header(active, cx)))
            .child(div().flex_1().min_h_0().w_full().child(body));
        let Some(width) = width.filter(|_| !expanded) else {
            return panel.flex_1();
        };
        row()
            .flex_1()
            .min_w_0()
            .h_full()
            .child(content)
            .child(
                split::divider("pane-resize", true)
                    .debug_selector(|| "pane-resize".into())
                    .on_drag(Resize, |_, _, _, cx| cx.new(|_| Empty))
                    .on_drag_move(cx.listener(
                        move |this, event: &DragMoveEvent<Resize>, window, cx| {
                            let next = window.viewport_size().width
                                - event.event.position.x
                                - px(HANDLE / 2.);
                            if let Some(width) = Workspace::new(this, window).clamp(next) {
                                this.panes.widths.insert(active, width);
                            }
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

    #[gpui::test]
    fn replay_keeps_layout_and_revocation_releases_hidden_session_views(
        cx: &mut gpui::TestAppContext,
    ) {
        use harness_wire::harness::agent::v1::{
            SessionEvent, SubscribeResponse, session_event::Event,
        };

        cx.update(|cx| {
            let mut host = Host::new(cx);
            let mut session = Session::new("chat");
            let snapshot = |remote| SubscribeResponse {
                session: Some(SessionInfo {
                    id: "chat".into(),
                    remote,
                    ..Default::default()
                }),
                ..Default::default()
            };
            session.apply(snapshot(false));
            for pane in [Pane::Inbox, Pane::Browser, Pane::Changes] {
                host.layout.show(pane, px(1300.), &host.widths);
                host.views.insert(pane, cx.new(|_| Empty).into());
            }
            let browser = host.views[&Pane::Browser].entity_id();
            session.subscribe();
            host.reconcile(&session);
            assert_eq!(host.views[&Pane::Browser].entity_id(), browser);
            assert_eq!(
                host.layout.tabs(),
                [Pane::Inbox, Pane::Browser, Pane::Changes]
            );

            session.apply(snapshot(true));
            host.reconcile(&session);
            assert!(!host.views.contains_key(&Pane::Browser));
            assert_eq!(host.layout.tabs(), [Pane::Inbox, Pane::Changes]);
            assert_eq!(host.active(), Some(Pane::Changes));

            session.apply(SubscribeResponse {
                event: Some(SessionEvent {
                    session_id: "chat".into(),
                    seq: 1,
                    event: Some(Event::SessionEnded(Default::default())),
                    ..Default::default()
                }),
                ..Default::default()
            });
            host.reconcile(&session);
            assert_eq!(host.layout.tabs(), [Pane::Inbox]);
            assert_eq!(host.active(), Some(Pane::Inbox));
            assert_eq!(host.views.len(), 1);
            assert!(host.views.contains_key(&Pane::Inbox));
        });
    }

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
        assert!(available(Pane::Changes, &info));
        assert!(available(Pane::Agents, &info));
        assert!(available(Pane::Checkpoints, &info));
        let offline = SessionInfo {
            remote_controllable: false,
            ..info
        };
        assert!(!available(Pane::Agents, &offline));
        assert!(available(Pane::Changes, &offline));
    }

    #[test]
    fn reopening_selects_the_existing_tab_and_closing_selects_a_neighbor() {
        let mut layout = Layout::default();
        for pane in [Pane::Tasks, Pane::Files, Pane::Changes, Pane::Files] {
            layout.show(pane, px(1300.), &HashMap::new());
        }
        assert_eq!(layout.tabs(), [Pane::Tasks, Pane::Files, Pane::Changes]);
        layout.close(Pane::Files);
        assert_eq!(layout.active, Some(Pane::Changes));
        layout.close(Pane::Changes);
        assert_eq!(layout.active, Some(Pane::Tasks));
        layout.close(Pane::Tasks);
        assert!(layout.active.is_none());
    }

    #[test]
    fn attempts_open_expanded_without_changing_neighboring_views() {
        let mut layout = Layout::default();
        for pane in [Pane::Tasks, Pane::Attempts] {
            layout.show(pane, px(1300.), &HashMap::new());
        }
        assert!(layout.expanded.contains(&Pane::Attempts));
        assert!(!layout.expanded.contains(&Pane::Tasks));
        layout.expanded.remove(&Pane::Attempts);
        layout.show(Pane::Attempts, px(1300.), &HashMap::new());
        assert!(layout.expanded.is_empty());
        layout.close(Pane::Attempts);
        layout.show(Pane::Attempts, px(1300.), &HashMap::new());
        assert!(layout.expanded.contains(&Pane::Attempts));
    }

    #[test]
    fn split_respects_both_minima_without_forgetting_the_preferred_width() {
        let mut layout = Layout::default();
        layout.show(Pane::Files, px(1300.), &HashMap::new());
        let widths = HashMap::from([(Pane::Files, px(720.))]);
        assert_eq!(layout.width(px(900.).into(), &widths), Some(px(579.)));
        assert_eq!(layout.width(px(640.).into(), &widths), Some(px(319.)));
        assert_eq!(layout.width(px(1300.).into(), &widths), Some(px(720.)));
    }

    #[test]
    fn saved_outer_split_is_independent_of_browser_css_minimum() {
        let workspace = Workspace {
            window: px(1440.),
            available: px(1144.),
        };
        let mut layout = Layout::default();
        layout.show(Pane::Browser, workspace, &HashMap::new());
        let initial = layout.width(workspace, &HashMap::new()).unwrap();
        assert!((f32::from(initial) - 1143. * 600. / 1180.).abs() < 0.01);
        let saved = HashMap::from([(Pane::Browser, px(256.))]);
        assert_eq!(layout.width(workspace, &saved), Some(px(256.)));
        assert_eq!(workspace.clamp(px(12.)), Some(px(1143.) * 0.08));
        assert_eq!(Workspace::from(px(340.)).clamp(px(256.)), None);
    }
}
