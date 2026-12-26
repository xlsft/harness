//! The pane registry owns stable routes. Views receive scoped operations and weak navigation.
mod artifacts;
mod attempts;
mod browser;
mod changes;
mod checkpoints;
mod context;
mod diagnostics;
mod extensions;
mod file_actions;
pub(crate) use file_actions::save_download;
mod files;
mod hooks;
mod inbox;
mod issues;
mod providers;
mod remote;
pub(crate) mod resource;
mod scheduled;
mod search;
mod settings;
mod side_chats;
mod simulator;
mod speech;
mod tasks;
mod terminal;
mod time;
mod tools;

use super::Shell;
pub(super) use artifacts::artifact_appearance;
pub(super) use changes::ReviewOutbox;
use gpui::{AnyView, App, WeakEntity, Window};
use harness_actions::{Command, Service};
use harness_locales::tt;
use harness_session::{Catalog, Session};
use harness_wire::harness::agent::v1::{InitializeResponse, SessionInfo};
pub(super) use side_chats::append_quote;
use std::sync::{Arc, RwLock};
pub(super) use terminal::reveal_terminal;

#[derive(Clone)]
pub(crate) struct PaneContext {
    pub(crate) shell: WeakEntity<Shell>,
    pub(crate) service: Service,
    pub(crate) session_id: String,
    pub(crate) session: Option<Arc<RwLock<Session>>>,
    pub(crate) section: Option<String>,
}

fn project_folder(info: &SessionInfo) -> &str {
    if info.remote || info.no_folder {
        ""
    } else {
        &info.cwd
    }
}

impl PaneContext {
    fn project_folder(&self) -> String {
        self.session
            .as_ref()
            .and_then(|session| {
                let session = session.read().ok()?;
                let info = session.info()?;
                (info.id == self.session_id).then(|| project_folder(info).to_owned())
            })
            .unwrap_or_default()
    }

    pub(super) fn profile(&self, cx: &App) -> Option<Arc<InitializeResponse>> {
        self.shell.upgrade()?.read(cx).profile.clone()
    }

    fn update_models(&self, response: InitializeResponse, cx: &mut App) {
        let _ = self.shell.update(cx, |shell, cx| {
            if let Some(profile) = shell.profile.as_mut()
                && profile.user_email == response.user_email
            {
                let profile = Arc::make_mut(profile);
                profile.models = response.models;
                profile.model_ids = response.model_ids;
                profile.default_model = response.default_model;
                cx.notify();
            }
        });
    }

    fn catalog(&self, cx: &App) -> Catalog {
        self.shell
            .upgrade()
            .map(|shell| shell.read(cx).sessions.clone())
            .unwrap_or_default()
    }

    fn changes_for(&self, info: &SessionInfo, window: &mut Window, cx: &mut App) -> AnyView {
        // Keep live review comments when the compared attempt is the open session.
        let session = self
            .session
            .as_ref()
            .filter(|_| self.session_id == info.id)
            .cloned()
            .unwrap_or_else(|| Arc::new(RwLock::new(Session::from_info(info.clone()))));
        let ctx = Self {
            session: Some(session),
            session_id: info.id.clone(),
            section: None,
            ..self.clone()
        };
        changes::open(ctx, window, cx)
    }

    fn open_session(&self, id: &str, cx: &mut App) {
        let _ = self.shell.update(cx, |shell, cx| {
            if !id.is_empty() && shell.can_navigate() {
                shell.navigate(Command::Open(id.to_owned()), cx);
            }
        });
    }

    fn mcp_revision(&self) -> Option<(String, u64)> {
        let session = self.session.as_ref()?.read().ok()?;
        (session.id() == self.session_id)
            .then(|| (session.log_id().to_owned(), session.mcp_revision()))
    }

    fn attach(&self, path: &str, window: &mut Window, cx: &mut App) {
        self.append_draft(&format!("@{path} "), window, cx);
    }

    fn can_open(&self, pane: Pane, cx: &App) -> bool {
        self.shell
            .upgrade()
            .is_some_and(|shell| shell.read(cx).pane_available(pane))
    }

    fn open_pane(&self, pane: Pane, window: &mut Window, cx: &mut App) {
        let _ = self
            .shell
            .update(cx, |shell, cx| shell.open_pane(pane, window, cx));
    }

    fn open_target(&self, pane: Pane, target: &str, window: &mut Window, cx: &mut App) {
        let _ = self.shell.update(cx, |shell, cx| {
            if shell.selected.as_deref().unwrap_or_default() == self.session_id {
                shell.open_target(pane, target, window, cx);
            }
        });
    }

    fn close_pane(&self, pane: Pane, source: gpui::EntityId, cx: &mut App) {
        let _ = self
            .shell
            .update(cx, |shell, cx| shell.close_pane_source(pane, source, cx));
    }

    fn active_host(&self, cx: &App) -> Option<String> {
        self.shell.upgrade()?.read(cx).active_host.clone()
    }

    fn registry(&self, cx: &App) -> Option<Arc<harness_workspace::Registry>> {
        Some(self.shell.upgrade()?.read(cx).registry.clone())
    }

    fn append_draft(&self, text: &str, window: &mut Window, cx: &mut App) {
        let _ = self.shell.update(cx, |shell, cx| {
            if shell.can_navigate() && shell.selected.as_deref() == Some(&self.session_id) {
                shell.append_draft(text, window, cx);
                shell.focus_composer = true;
                cx.notify();
            }
        });
    }

    fn new_draft(&self, text: &str, window: &mut Window, cx: &mut App) {
        self.new_folder_draft("", text, window, cx);
    }

    fn new_issue_draft(
        &self,
        draft: harness_wire::harness::agent::v1::PrepareIssueSessionResponse,
        window: &mut Window,
        cx: &mut App,
    ) {
        let _ = self
            .shell
            .update(cx, |shell, cx| shell.new_issue_draft(draft, window, cx));
    }

    fn new_folder_draft(&self, folder: &str, text: &str, window: &mut Window, cx: &mut App) {
        let _ = self.shell.update(cx, |shell, cx| {
            if shell.new_session(window, cx) {
                if !folder.is_empty() {
                    shell.choose_folder(folder.to_owned(), cx);
                }
                shell.append_draft(text, window, cx);
            }
        });
    }
}

macro_rules! panes {
    ($($name:ident($id:literal, $icon:literal, $title:expr, $session:literal, $open:path)),+ $(,)?) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
        pub(crate) enum Pane { $($name),+ }
        impl Pane {
            pub(crate) const ALL:&[Self]=&[$(Self::$name),+];
            pub(crate) fn id(self)-> &'static str { match self { $(Self::$name => $id),+ } }
            pub(crate) fn from_id(id:&str)->Option<Self> { Self::ALL.iter().copied().find(|pane|pane.id()==id) }
            pub(crate) fn title(self)-> &'static str { match self { $(Self::$name => $title),+ } }
            pub(crate) fn icon(self)-> &'static str { match self { $(Self::$name => $icon),+ } }
            pub(crate) fn session(self)->bool { match self { $(Self::$name => $session),+ } }
            pub(crate) fn open(self,ctx:PaneContext,window:&mut Window,cx:&mut App)->AnyView {
                match self { $(Self::$name => $open(ctx,window,cx)),+ }
            }
        }
    }
}

panes! {
    Tasks("tasks","tasks",tt("workspace.pane.tasks"),true,tasks::open),
    Attempts("attempts","diff",tt("attempts.title"),true,attempts::open),
    Agents("agents","agent",tt("agents.title"),true,tasks::open_agents),
    Files("files","folder",tt("pane.files.title"),true,files::open),
    Changes("diff","diff",tt("pane.changes.title"),true,changes::open),
    Context("context","chart",tt("session.context.title"),true,context::open),
    Checkpoints("checkpoints","history",tt("workspace.pane.checkpoints"),true,checkpoints::open),
    SideChats("sidechat","chat",tt("sideChat.title"),true,side_chats::open),
    Terminal("terminal","terminal",tt("workspace.pane.terminal"),true,terminal::open),
    Browser("browser","globe",tt("pane.browser.title"),true,browser::open),
    Simulator("simulator","phone",tt("simulator.title"),true,simulator::open),
    Remote("remote","terminal",tt("remote.title"),false,remote::open),
    Settings("settings","settings",tt("pane.settings.title"),false,settings::open),
    Speech("speech","speaker",tt("settings.speech.title"),false,speech::open),
    Inbox("inbox","list",tt("workspace.pane.inbox"),false,inbox::open),
    Issues("issues","tasks",tt("issues.title"),false,issues::open),
    Scheduled("scheduled","clock",tt("workspace.pane.scheduled"),false,scheduled::open),
    Extensions("extensions","sliders",tt("workspace.pane.extensions"),false,extensions::open),
    Diagnostics("diagnostics","monitor",tt("workspace.pane.diagnostics"),false,diagnostics::open),
    Providers("providers","server",tt("workspace.pane.providers"),false,providers::open),
    Hooks("hooks","hook",tt("hooks.title"),false,hooks::open),
    Tools("tools","box",tt("tools.catalog.title"),true,tools::open),
    Artifacts("artifact","copy",tt("workspace.pane.artifacts"),false,artifacts::open),
}

impl Pane {
    pub(crate) fn uses_session(self) -> bool {
        self.session() || matches!(self, Self::Extensions | Self::Hooks | Self::Settings)
    }

    pub(crate) fn settings(section: &str) -> Self {
        match section {
            "providers" | "models" => Self::Providers,
            "speech" | "stt" | "tts" => Self::Speech,
            "trackers" | "issues" => Self::Issues,
            "ssh" | "cloud" | "remote" => Self::Remote,
            "hooks" => Self::Hooks,
            "diagnostics" | "about" => Self::Diagnostics,
            _ => Self::Settings,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::AssetSource;
    #[test]
    fn remote_and_private_sessions_never_supply_local_project_paths() {
        let mut info = SessionInfo {
            cwd: "/repo".into(),
            ..Default::default()
        };
        assert_eq!(project_folder(&info), "/repo");
        info.remote = true;
        assert_eq!(project_folder(&info), "");
        info.remote = false;
        info.no_folder = true;
        assert_eq!(project_folder(&info), "");
    }

    #[test]
    fn persisted_routes_resolve_without_collisions() {
        for &pane in Pane::ALL {
            assert_eq!(Pane::from_id(pane.id()), Some(pane));
            let mask = format!("icons/{}.svg", pane.icon());
            assert!(harness_ui::Icons.load(&mask).unwrap().is_some(), "{mask}");
        }
        assert_eq!(Pane::from_id("removed"), None);
    }
}
