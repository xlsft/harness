use std::{
    path::{Path, PathBuf},
    sync::Arc,
};

use gpui::Context;
use harness_locales::tt;
use harness_session::Session;
use harness_workspace::Context as Availability;

use super::Shell;

pub(super) type ResolvePath = fn(&str, &str) -> std::io::Result<PathBuf>;

pub(super) fn availability(session: &Session, host: Option<&str>) -> Availability {
    let Some(info) = session.info() else {
        return Availability::default();
    };
    Availability {
        remote: info.remote,
        interruptible: session.writable() && session.turn_running(),
        can_open_file: host.is_none()
            && !info.no_folder
            && session.writable()
            && !info.remote
            && Path::new(&info.cwd).is_absolute(),
    }
}

impl Shell {
    pub(super) fn reveal(&mut self, tool_id: &str, cx: &mut Context<Self>) {
        if self.revealing || self.busy() {
            return;
        }
        let Some(active) = self.active.clone() else {
            return;
        };
        let Ok(session) = active.read() else { return };
        let Some(info) = session.info() else { return };
        let Some(call) = session.tool(tool_id) else {
            return;
        };
        let Some(target) = self
            .registry
            .file_target(call, availability(&session, self.active_host.as_deref()))
        else {
            return;
        };
        let cwd = info.cwd.clone();
        let log = session.log_id().to_owned();
        drop(session);
        let resolve = self.resolve_path;
        self.revealing = true;
        self.transcript
            .update(cx, |view, cx| view.set_busy(true, cx));
        cx.spawn(async move |view, cx| {
            let result = cx
                .background_executor()
                .spawn(async move { (resolve(&cwd, &target.path), cwd) })
                .await;
            let _ = view.update(cx, |this, cx| {
                if !this
                    .active
                    .as_ref()
                    .is_some_and(|current| Arc::ptr_eq(current, &active))
                {
                    return;
                }
                this.revealing = false;
                this.transcript
                    .update(cx, |view, cx| view.set_busy(this.busy(), cx));
                let (path, cwd) = result;
                let Ok(session) = active.read() else { return };
                if session.log_id() != log
                    || !availability(&session, this.active_host.as_deref()).can_open_file
                    || session.info().is_none_or(|info| info.cwd != cwd)
                {
                    return;
                }
                drop(session);
                match path {
                    Ok(path) => cx.reveal_path(&path),
                    Err(_) => this.error = Some(tt("files.error.reveal").into()),
                }
                cx.notify();
            });
        })
        .detach();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{SessionInfo, SubscribeResponse};

    #[test]
    fn only_local_session_paths_can_be_revealed() {
        let mut session = Session::new("s");
        for (remote, cwd, allowed) in [
            (true, "/tmp", false),
            (false, "ssh://example", false),
            (false, "", false),
            (false, std::env::temp_dir().to_str().unwrap(), true),
        ] {
            session.apply(SubscribeResponse {
                session: Some(SessionInfo {
                    id: "s".into(),
                    remote,
                    remote_controllable: true,
                    cwd: cwd.into(),
                    ..Default::default()
                }),
                ..Default::default()
            });
            assert!(!availability(&session, Some("ssh")).can_open_file);
            assert_eq!(availability(&session, None).can_open_file, allowed);
        }
    }
}
