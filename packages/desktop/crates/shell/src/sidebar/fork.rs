use gpui::Context;
use harness_locales::tt;
use harness_ui::{Menu, menu_item};
use harness_wire::harness::agent::v1::{CreateSessionRequest, SessionFeature, SessionInfo};

use crate::{Command, Shell};

fn supported(info: &SessionInfo) -> bool {
    !info.archived
        && !info
            .unsupported_features
            .contains(&(SessionFeature::Fork as i32))
}

fn request(info: &SessionInfo, destination: Option<String>) -> Option<CreateSessionRequest> {
    if !supported(info) || info.remote != destination.is_some() {
        return None;
    }
    Some(CreateSessionRequest {
        cwd: destination.unwrap_or_else(|| info.cwd.clone()),
        resume_session_id: info.id.clone(),
        fork: true,
        ..Default::default()
    })
}

impl Shell {
    pub(super) fn fork_action(
        &self,
        actions: Menu,
        info: &SessionInfo,
        cx: &mut Context<Self>,
    ) -> Menu {
        // A local directory picker cannot select paths on an SSH host.
        if !supported(info) || (info.remote && self.active_host.is_some()) {
            return actions;
        }
        let parent = info.id.clone();
        let remote = info.remote;
        actions.item(
            menu_item(if remote {
                tt("session.history.continueHere")
            } else {
                tt("session.history.fork")
            })
            .icon("branch")
            .debug_id("session-fork")
            .on_click(cx.listener(move |this, _, _, cx| {
                if remote {
                    let id = parent.clone();
                    this.with_directory(cx, move |this, path, cx| {
                        this.fork_session(&id, Some(path), cx)
                    });
                } else {
                    this.fork_session(&parent, None, cx);
                }
            })),
        )
    }

    fn fork_session(&mut self, id: &str, folder: Option<String>, cx: &mut Context<Self>) {
        let Some(request) = self.sessions.get(id).and_then(|info| request(info, folder)) else {
            return;
        };
        if self.navigate(Command::Create(Box::new(request)), cx) {
            self.pending_link = None;
            self.show_sidebar = false;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remote_forks_require_a_local_destination_and_recheck_support() {
        let mut info = SessionInfo {
            id: "parent".into(),
            cwd: "/project".into(),
            ..Default::default()
        };
        let local = request(&info, None).unwrap();
        assert!(local.fork);
        assert_eq!(local.resume_session_id, info.id);
        assert_eq!(local.cwd, info.cwd);
        assert!(request(&info, Some("/other".into())).is_none());
        info.remote = true;
        assert!(request(&info, None).is_none());
        assert_eq!(request(&info, Some("/here".into())).unwrap().cwd, "/here");
        info.unsupported_features.push(SessionFeature::Fork as i32);
        assert!(request(&info, Some("/here".into())).is_none());
        info.unsupported_features.clear();
        info.archived = true;
        assert!(request(&info, Some("/here".into())).is_none());
    }
}
