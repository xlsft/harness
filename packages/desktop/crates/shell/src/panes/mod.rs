//! The pane registry owns stable routes. Views receive scoped operations and weak navigation.
mod artifacts;
mod attempts;
mod browser;
mod changes;
mod checkpoints;
mod context;
mod diagnostics;
mod drafts;
mod extensions;
mod file_actions;
pub(crate) use file_actions::save_download;
mod files;
mod hooks;
mod inbox;
mod issues;
mod knowledge;
mod navigation;
mod providers;
mod remote;
pub(crate) mod resource;
mod scheduled;
mod scope;
mod search;
mod settings;
mod settings_dialog;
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
use gpui::{AnyView, App, Window};
use harness_locales::tt;
pub(crate) use scope::PaneContext;
use scope::local_info;
pub(super) use side_chats::append_quote;
pub(super) use terminal::reveal_terminal;

#[derive(Clone, Copy, PartialEq, Eq)]
enum Placement {
    Panel,
    Page,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum SessionScope {
    Global,
    Optional,
    Required,
}

macro_rules! panes {
    ($($name:ident($id:literal, $icon:literal, $title:expr, $placement:ident, $scope:ident, $open:path)),+ $(,)?) => {
        #[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
        pub(crate) enum Pane { $($name),+ }
        impl Pane {
            pub(crate) const ALL:&[Self]=&[$(Self::$name),+];
            pub(crate) fn id(self)-> &'static str { match self { $(Self::$name => $id),+ } }
            pub(crate) fn from_id(id:&str)->Option<Self> { Self::ALL.iter().copied().find(|pane|pane.id()==id) }
            pub(crate) fn title(self)-> &'static str { match self { $(Self::$name => $title),+ } }
            pub(crate) fn icon(self)-> &'static str { match self { $(Self::$name => $icon),+ } }
            fn scope(self) -> SessionScope { match self { $(Self::$name => SessionScope::$scope),+ } }
            pub(crate) fn is_page(self) -> bool {
                let placement = match self { $(Self::$name => Placement::$placement),+ };
                placement == Placement::Page
            }
            pub(crate) fn open(self,ctx:PaneContext,window:&mut Window,cx:&mut App)->AnyView {
                match self { $(Self::$name => $open(ctx,window,cx)),+ }
            }
        }
    }
}

panes! {
    Tasks("tasks","tasks",tt("workspace.pane.tasks"), Panel, Required, tasks::open),
    Attempts("attempts","diff",tt("attempts.title"), Page, Required, attempts::open),
    Agents("agents","agent",tt("agents.title"), Panel, Required, tasks::open_agents),
    Files("files","folder",tt("pane.files.title"), Panel, Required, files::open),
    Changes("diff","diff",tt("pane.changes.title"), Panel, Required, changes::open),
    Context("context","chart",tt("session.context.title"), Panel, Required, context::open),
    Checkpoints("checkpoints","history",tt("workspace.pane.checkpoints"), Panel, Required, checkpoints::open),
    SideChats("sidechat","chat",tt("sideChat.title"), Panel, Required, side_chats::open),
    Terminal("terminal","terminal",tt("workspace.pane.terminal"), Panel, Required, terminal::open),
    Browser("browser","globe",tt("pane.browser.title"), Panel, Required, browser::open),
    Simulator("simulator","phone",tt("simulator.title"), Panel, Required, simulator::open),
    Remote("remote","terminal",tt("remote.title"), Panel, Global, remote::open),
    Speech("speech","speaker",tt("settings.speech.title"), Panel, Global, speech::open),
    Inbox("inbox","list",tt("workspace.pane.inbox"), Page, Global, inbox::open),
    Knowledge("knowledge","page",tt("knowledge.title"), Page, Global, knowledge::open),
    Issues("issues","tasks",tt("issues.title"), Page, Global, issues::open),
    Scheduled("scheduled","clock",tt("workspace.pane.scheduled"), Page, Global, scheduled::open),
    Extensions("extensions","sliders",tt("workspace.pane.extensions"), Page, Optional, extensions::open),
    Diagnostics("diagnostics","monitor",tt("workspace.pane.diagnostics"), Panel, Global, diagnostics::open),
    Providers("providers","server",tt("workspace.pane.providers"), Panel, Global, providers::open),
    Hooks("hooks","hook",tt("hooks.title"), Panel, Optional, hooks::open),
    Tools("tools","box",tt("tools.catalog.title"), Panel, Required, tools::open),
    Artifacts("artifact","copy",tt("workspace.pane.artifacts"), Page, Global, artifacts::open),
}

impl Pane {
    pub(crate) fn session(self) -> bool {
        self.scope() == SessionScope::Required
    }

    pub(crate) fn uses_session(self) -> bool {
        self.scope() != SessionScope::Global
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::AssetSource;
    #[test]
    fn presentation_is_independent_of_session_requirements() {
        assert!(Pane::Artifacts.is_page());
        assert!(!Pane::Artifacts.uses_session());
        assert!(Pane::Extensions.is_page() && Pane::Extensions.uses_session());
        assert!(Pane::Attempts.is_page() && Pane::Attempts.session());
        assert!(!Pane::Files.is_page() && Pane::Files.session());
        assert_eq!(Pane::from_id("settings"), None);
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
