//! Explicit task snapshots use the session's user-message channel without touching its draft.

use gpui::Context;
use harness_wire::harness::agent::v1::{SendUserMessageRequest, SendUserMessageResponse};
use uuid::Uuid;

use super::{Activity, Resource};
use crate::attachments::Attachments;

#[derive(Default)]
pub(super) struct Share {
    pub task: Option<String>,
    attempt: Option<SendUserMessageRequest>,
    pub result: Resource<SendUserMessageResponse>,
}

impl Share {
    pub fn begin(
        &mut self,
        session_id: &str,
        id: &str,
        tail: &str,
    ) -> Option<SendUserMessageRequest> {
        if self.result.loading() || session_id.is_empty() {
            return None;
        }
        let content = Attachments::default().content(harness_workspace::task::message(id, tail)?);
        let attempt = self
            .attempt
            .take()
            .filter(|request| request.session_id == session_id && request.content == content)
            .unwrap_or_else(|| SendUserMessageRequest {
                session_id: session_id.to_owned(),
                uuid: Uuid::new_v4().to_string(),
                content,
                ..Default::default()
            });
        self.task = Some(id.to_owned());
        self.attempt = Some(attempt.clone());
        Some(attempt)
    }

    pub fn acknowledge(&mut self) {
        self.attempt = None;
        self.task = None;
    }
}

impl Activity {
    pub(super) fn send_output(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some(handle) = self.context.session.clone() else {
            return;
        };
        let Ok(session) = handle.read() else { return };
        if self.share.result.loading()
            || !self.writable(&session)
            || self.index.log != session.log_id()
        {
            return;
        }
        self.sync(&session, cx);
        let Some((_, task)) = self
            .index
            .runs(session.events(), self.snapshot.data())
            .find(|(key, task)| *key == id && task.running())
        else {
            return;
        };
        let Some(request) = self.share.begin(session.id(), id, task.tail) else {
            return;
        };
        let service = self.context.service.clone();
        self.share.result.load_then(
            cx,
            |view| &mut view.share.result,
            async move { service.send_user_message(request).await },
            |view, _| view.share.acknowledge(),
        );
    }
}
