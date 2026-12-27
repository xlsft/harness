//! Resolve shared session data against the identity captured at mount time.
use super::{Pane, Shell};
use gpui::{AnyView, App, WeakEntity, Window};
use harness_actions::Service;
use harness_session::{Catalog, Session};
use harness_wire::harness::agent::v1::{InitializeResponse, SessionInfo};
use std::sync::{Arc, RwLock};

#[derive(Clone)]
pub(crate) struct PaneContext {
    pub(crate) shell: WeakEntity<Shell>,
    pub(crate) service: Service,
    pub(crate) session_id: String,
    pub(crate) session: Option<Arc<RwLock<Session>>>,
    pub(crate) section: Option<String>,
}

pub(super) fn local_info<'a>(session: &'a Session, expected: &str) -> Option<&'a SessionInfo> {
    if expected.is_empty() || session.ended() || session.id() != expected {
        return None;
    }
    session
        .info()
        .filter(|info| !info.remote && info.id == expected)
}

fn project_folder(info: &SessionInfo) -> &str {
    if info.remote || info.no_folder {
        ""
    } else {
        &info.cwd
    }
}

impl PaneContext {
    pub(super) fn local_info<T>(&self, read: impl FnOnce(&SessionInfo) -> T) -> Option<T> {
        let session = self.session.as_ref()?.read().ok()?;
        local_info(&session, &self.session_id).map(read)
    }

    pub(super) fn project_folder(&self) -> String {
        self.local_info(|info| project_folder(info).to_owned())
            .unwrap_or_default()
    }

    pub(super) fn profile(&self, cx: &App) -> Option<Arc<InitializeResponse>> {
        self.shell.upgrade()?.read(cx).profile.clone()
    }

    pub(super) fn catalog(&self, cx: &App) -> Catalog {
        self.shell
            .upgrade()
            .map(|shell| shell.read(cx).sessions.clone())
            .unwrap_or_default()
    }

    pub(super) fn changes_for(
        &self,
        info: &SessionInfo,
        window: &mut Window,
        cx: &mut App,
    ) -> AnyView {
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
        Pane::Changes.open(ctx, window, cx)
    }

    pub(super) fn mcp_revision(&self) -> Option<(String, u64)> {
        let session = self.session.as_ref()?.read().ok()?;
        (session.id() == self.session_id)
            .then(|| (session.log_id().to_owned(), session.mcp_revision()))
    }

    pub(super) fn active_host(&self, cx: &App) -> Option<String> {
        self.shell.upgrade()?.read(cx).active_host.clone()
    }

    pub(super) fn registry(&self, cx: &App) -> Option<Arc<harness_workspace::Registry>> {
        Some(self.shell.upgrade()?.read(cx).registry.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_operations_reject_stale_and_relay_sessions() {
        let mut info = SessionInfo {
            id: "active".into(),
            ..Default::default()
        };
        let session = Session::from_info(info.clone());
        assert!(local_info(&session, "active").is_some());
        assert!(local_info(&session, "previous").is_none());
        assert!(local_info(&session, "").is_none());
        info.remote = true;
        assert!(local_info(&Session::from_info(info), "active").is_none());
    }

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
}
