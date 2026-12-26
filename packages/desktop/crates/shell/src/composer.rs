mod issue;
mod modes;
mod worktree;

use crate::resource::Resource;
use harness_wire::harness::agent::v1::RunShellCommandResponse;
use modes::Mode;
use std::collections::HashMap;

use gpui::Context;
use harness_session::Session;
use harness_wire::harness::agent::v1::{CreateSessionRequest, SendUserMessageRequest};
use uuid::Uuid;

use super::{Command, Screen, Shell, attachments::Attachments};

#[derive(Default)]
pub(super) struct Drafts {
    pub(super) mode: Mode,
    shell: Resource<RunShellCommandResponse>,
    stop: Resource<harness_wire::harness::agent::v1::StopShellCommandResponse>,
    saved: HashMap<String, (String, Attachments, Mode)>,
    new_session: (String, Attachments),
    pub(super) attachments: Attachments,
    pub(super) options: CreateSessionRequest,
    attempts: HashMap<String, Attempt>,
    pending: Option<Submission>,
    launch: issue::Launch,
}

struct Attempt {
    mode: Mode,
    revision: Option<Uuid>,
    text: String,
    uuid: String,
}

enum Submission {
    Creating(String),
    Opening { id: String, text: String },
    Sending(String),
}

impl Drafts {
    pub(super) fn retain_sessions(&mut self, sessions: &harness_session::Catalog) {
        self.saved.retain(|id, _| sessions.get(id).is_some());
        self.attempts.retain(|id, _| sessions.get(id).is_some());
    }

    pub(super) fn sending(&self) -> bool {
        self.pending.is_some() || self.shell.loading()
    }

    pub(super) fn switch(&mut self, from: Option<String>, text: &str, to: Option<&str>) -> String {
        if let Some(Submission::Opening { id, .. }) = &self.pending {
            if from.is_none() && to == Some(id) {
                return text.to_owned();
            }
            self.pending = None;
        }
        self.attachments.cancel();
        self.shell.clear();
        self.stop.clear();
        let mode = std::mem::take(&mut self.mode);
        let files = std::mem::take(&mut self.attachments);
        if let Some(id) = from {
            if !text.is_empty() || !files.is_empty() {
                self.saved.insert(id, (text.to_owned(), files, mode));
            }
        } else {
            self.new_session = (text.to_owned(), files);
        }
        let (draft, files, mode) = match to {
            Some(id) => self.saved.remove(id).unwrap_or_default(),
            None => {
                let (draft, files) = std::mem::take(&mut self.new_session);
                (draft, files, Mode::Message)
            }
        };
        self.mode = mode;
        self.attachments = files;
        draft
    }

    pub(super) fn opened(&mut self, id: &str) {
        if let Some(Submission::Creating(text)) = &mut self.pending {
            self.options = Default::default();
            self.launch = Default::default();
            self.pending = Some(Submission::Opening {
                id: id.to_owned(),
                text: std::mem::take(text),
            });
        }
    }

    // Only an explicit submit can cross the create → open boundary. Never send a later edit.
    fn take_first_send(&mut self, session: &Session, current: &str) -> bool {
        let Some(Submission::Opening { id, text }) = &self.pending else {
            return false;
        };
        if !session.caught_up() {
            return false;
        }
        let submit = session.writable() && id == session.id() && text == current;
        self.pending = None;
        submit
    }

    fn begin(&mut self, id: &str, text: String) -> Command {
        let attempt = self
            .attempts
            .remove(id)
            .filter(|previous| {
                previous.mode == self.mode
                    && previous.text == text
                    && previous.revision == self.attachments.revision()
            })
            .unwrap_or_else(|| Attempt {
                mode: self.mode,
                revision: self.attachments.revision(),
                text: text.clone(),
                uuid: Uuid::new_v4().to_string(),
            });
        let uuid = attempt.uuid.clone();
        self.attempts.insert(id.to_owned(), attempt);
        self.pending = Some(Submission::Sending(id.to_owned()));
        Command::Send(SendUserMessageRequest {
            session_id: id.to_owned(),
            uuid,
            content: self.attachments.content(self.mode.message(text)),
            ..Default::default()
        })
    }

    // A late success must not clear edits made while sending, even in a background session.
    pub(super) fn acknowledge(&mut self, id: &str, active: Option<&str>, current: &str) -> bool {
        if !matches!(&self.pending, Some(Submission::Sending(target)) if target == id) {
            return false;
        }
        self.pending = None;
        let Some(submitted) = self.attempts.remove(id) else {
            return false;
        };
        if let Some((text, files, mode)) = self.saved.get_mut(id)
            && *mode == submitted.mode
            && files.revision() == submitted.revision
        {
            *files = Default::default();
            if text == &submitted.text {
                self.saved.remove(id);
            }
        }
        if active != Some(id) || self.attachments.revision() != submitted.revision {
            return false;
        }
        self.attachments = Default::default();
        submitted.text == current && submitted.mode == self.mode
    }

    pub(super) fn failed(&mut self) {
        self.launch.pending = None;
        self.pending = None;
    }
}

fn merge(current: &str, prompt: &str) -> String {
    if current.is_empty() {
        return prompt.into();
    }
    if prompt.is_empty() {
        return current.into();
    }
    format!("{current}\n\n{prompt}")
}

impl Shell {
    pub(super) fn append_draft(
        &mut self,
        prompt: &str,
        window: &mut gpui::Window,
        cx: &mut Context<Self>,
    ) {
        self.editor.update(cx, |editor, cx| {
            editor.set_value(merge(editor.value(), prompt), window, cx);
        });
        // Links, quotes and pane contributions provide message text, never executable input.
        if !prompt.is_empty() && !self.drafts.mode.normal() {
            self.reset_mode(cx);
        } else {
            self.refresh_slash(cx);
        }
    }

    pub(super) fn can_send(&self, session: Option<&Session>, cx: &Context<Self>) -> bool {
        if !matches!(self.screen, Screen::Sessions)
            || self.busy()
            || self.drafts.attachments.loading()
            || (self.editor.read(cx).value().trim().is_empty()
                && self.drafts.attachments.is_empty())
        {
            return false;
        }
        match session {
            Some(session) => {
                self.selected.as_deref() == Some(session.id())
                    && session.writable()
                    && self.drafts.mode.supported(session)
            }
            None => self.selected.is_none() && self.active.is_none() && !self.folder.picking(),
        }
    }

    pub(super) fn send(&mut self, cx: &mut Context<Self>) {
        let session = self.active.as_ref().and_then(|active| active.read().ok());
        if !self.can_send(session.as_deref(), cx) {
            return;
        }
        drop(session);
        let text = self.editor.read(cx).value().to_owned();
        let Some(id) = self.selected.as_deref() else {
            let (request, link) = self.drafts.launch.prepare(
                &self.drafts.options,
                self.folder.path(),
                self.can_use_worktree(),
                cx,
            );
            if self.dispatch(Command::Create(Box::new(request)), cx) {
                self.navigating = true;
                self.drafts.launch.pending = link;
                self.drafts.pending = Some(Submission::Creating(text));
            }
            return;
        };
        if self.drafts.mode.shell() {
            return self.run_draft(id.to_owned(), text, cx);
        }
        let command = self.drafts.begin(id, text);
        if !self.dispatch(command, cx) {
            self.drafts.failed();
        }
    }

    pub(super) fn submit_opened(&mut self, cx: &mut Context<Self>) {
        if !matches!(self.drafts.pending, Some(Submission::Opening { .. })) {
            return;
        }
        let Some(active) = &self.active else { return };
        let Ok(session) = active.read() else { return };
        if self
            .drafts
            .take_first_send(&session, self.editor.read(cx).value())
        {
            drop(session);
            self.send(cx);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::{SessionInfo, SubscribeResponse};

    fn connected(id: &str) -> Session {
        let mut session = Session::new(id);
        session.apply(SubscribeResponse {
            log_id: "log".into(),
            session: Some(SessionInfo {
                id: id.into(),
                ..Default::default()
            }),
            ..Default::default()
        });
        session
    }

    fn send_uuid(drafts: &mut Drafts, id: &str, text: &str) -> String {
        let Command::Send(request) = drafts.begin(id, text.into()) else {
            unreachable!()
        };
        request.uuid
    }

    #[test]
    fn editing_during_send_preserves_the_new_draft() {
        let mut drafts = Drafts::default();
        drafts.begin("one", "old".into());
        assert!(!drafts.acknowledge("one", Some("one"), "new"));
        assert!(!drafts.sending());
    }

    #[test]
    fn switching_sessions_keeps_drafts_separate_and_handles_late_ack() {
        let mut drafts = Drafts::default();
        drafts.begin("one", "a".into());
        assert_eq!(drafts.switch(Some("one".into()), "a", Some("two")), "");
        assert!(!drafts.acknowledge("two", Some("two"), "b"));
        assert!(drafts.sending());
        assert!(!drafts.acknowledge("one", Some("two"), "b"));
        assert_eq!(drafts.switch(Some("two".into()), "b", Some("one")), "");
        assert_eq!(drafts.switch(Some("one".into()), "", Some("two")), "b");
    }

    #[test]
    fn manual_retry_reuses_only_the_same_unacknowledged_message_id() {
        let mut drafts = Drafts::default();
        let first = send_uuid(&mut drafts, "one", "a");
        drafts.failed();
        assert_ne!(send_uuid(&mut drafts, "two", "a"), first);
        drafts.failed();
        assert_eq!(send_uuid(&mut drafts, "one", "a"), first);
        assert!(drafts.acknowledge("one", Some("one"), "a"));
        let next = send_uuid(&mut drafts, "one", "a");
        assert_ne!(next, first);
        drafts.failed();
        assert_ne!(send_uuid(&mut drafts, "one", "a "), next);
    }

    #[test]
    fn ordinary_navigation_never_submits_a_new_session_draft() {
        let mut drafts = Drafts::default();
        drafts.opened("existing");
        assert_eq!(drafts.switch(None, "link", Some("existing")), "");
        assert!(!drafts.take_first_send(&connected("existing"), "link"));
        assert_eq!(drafts.switch(Some("existing".into()), "edit", None), "link");
    }

    #[test]
    fn draft_options_survive_retry_and_navigation_until_creation_succeeds() {
        let mut drafts = Drafts::default();
        drafts.options.model = "selected".into();
        drafts.pending = Some(Submission::Creating("draft".into()));
        drafts.failed();
        drafts.opened("unrelated");
        assert_eq!(drafts.options.model, "selected");
        drafts.pending = Some(Submission::Creating("draft".into()));
        drafts.opened("created");
        assert_eq!(drafts.options, CreateSessionRequest::default());
    }

    #[test]
    fn first_submit_waits_for_the_new_session_and_runs_once() {
        let mut drafts = Drafts {
            pending: Some(Submission::Creating("first".into())),
            ..Default::default()
        };
        drafts.opened("new");
        assert_eq!(drafts.switch(None, "first", Some("new")), "first");
        assert!(!drafts.take_first_send(&Session::new("new"), "first"));
        let session = connected("new");
        assert!(drafts.take_first_send(&session, "first"));
        assert!(!drafts.take_first_send(&session, "first"));
        assert_eq!(drafts.switch(Some("new".into()), "", None), "");
    }

    #[test]
    fn changing_the_first_prompt_or_disconnecting_requires_another_submit() {
        let session = connected("new");
        for current in ["first", "edited"] {
            let mut drafts = Drafts {
                pending: Some(Submission::Creating("first".into())),
                ..Default::default()
            };
            drafts.opened("new");
            if current == "first" {
                drafts.failed();
            }
            assert!(!drafts.take_first_send(&session, current));
            assert!(!drafts.sending());
        }
    }
    #[test]
    fn link_prompt_preserves_unsent_content_and_whitespace() {
        assert_eq!(merge("draft ", " test"), "draft \n\n test");
        assert_eq!(merge("", "new"), "new");
        assert_eq!(merge("old", ""), "old");
    }
}
