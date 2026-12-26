use super::{Drafts, Screen, Shell, worktree::Worktree};
use gpui::{App, Context, Focusable, Window};
use harness_wire::harness::{
    agent::v1::{CreateSessionRequest, PrepareIssueSessionResponse},
    library::v1::LinkCardRequest,
};
use std::sync::Arc;

#[derive(Default)]
pub(super) struct Launch {
    issue: Option<PrepareIssueSessionResponse>,
    pub(super) worktree: Worktree,
    pub(super) pending: Option<LinkCardRequest>,
}

impl Launch {
    pub(super) fn prepare(
        &self,
        options: &CreateSessionRequest,
        cwd: &str,
        supported: bool,
        cx: &App,
    ) -> (CreateSessionRequest, Option<LinkCardRequest>) {
        let mut request = CreateSessionRequest {
            cwd: cwd.into(),
            worktree: self.worktree.options(supported, cx),
            ..options.clone()
        };
        let link = self.configure(&mut request);
        (request, link)
    }

    fn configure(&self, request: &mut CreateSessionRequest) -> Option<LinkCardRequest> {
        if let Some(tree) = &mut request.worktree {
            if !tree.from_pr.is_empty() {
                tree.base_ref.clear();
                tree.branch.clear();
            } else if let Some(issue) = &self.issue {
                tree.branch.clone_from(&issue.branch);
            }
        }
        let issue = self
            .issue
            .as_ref()
            .filter(|issue| !issue.card_id.is_empty())?;
        Some(LinkCardRequest {
            id: issue.card_id.clone(),
            branch: if request.worktree.is_some() {
                issue.branch.clone()
            } else {
                String::new()
            },
            ..Default::default()
        })
    }
}

impl Drafts {
    pub(crate) fn disconnect(&mut self) {
        self.failed();
        self.launch = Launch::default();
    }
}

impl Shell {
    pub(crate) fn new_issue_draft(
        &mut self,
        draft: PrepareIssueSessionResponse,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if !matches!(self.screen, Screen::Sessions) || !self.new_session(window, cx) {
            return;
        }
        let linked = !draft.folder.is_empty();
        self.drafts.launch.worktree = Worktree::default();
        if linked {
            self.choose_folder(draft.folder.clone(), cx);
        }
        self.set_worktree(linked, window, cx);
        if self
            .drafts
            .launch
            .issue
            .as_ref()
            .is_some_and(|previous| previous.prompt == self.editor.read(cx).value())
        {
            self.editor
                .update(cx, |input, cx| input.set_value("", window, cx));
        }
        self.append_draft(&draft.prompt, window, cx);
        self.drafts.launch.issue = Some(draft);
        self.editor.read(cx).focus_handle(cx).focus(window);
    }

    pub(crate) fn opened_draft(&mut self, id: &str, cx: &mut Context<Self>) {
        let link = self.drafts.launch.pending.take();
        self.drafts.opened(id);
        let (Some(mut link), Some(profile)) = (link, self.profile.clone()) else {
            return;
        };
        link.session_id = id.into();
        cx.spawn(async move |view, cx| {
            let Ok(Some(service)) = view.update(cx, |shell, _| {
                shell
                    .profile
                    .as_ref()
                    .filter(|current| Arc::ptr_eq(current, &profile))
                    .map(|_| shell.service())
            }) else {
                return;
            };
            // The session already exists. A failed backlink must not delay or retry its first message.
            let _ = service.link_card(link).await;
        })
        .detach();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::WorktreeOptions;

    fn launch() -> Launch {
        Launch {
            issue: Some(PrepareIssueSessionResponse {
                card_id: "issue".into(),
                branch: "fix".into(),
                ..Default::default()
            }),
            ..Default::default()
        }
    }

    #[test]
    fn in_place_links_the_card_without_a_branch() {
        let mut request = CreateSessionRequest::default();
        let link = launch().configure(&mut request).unwrap();
        assert_eq!(link.id, "issue");
        assert!(link.branch.is_empty());
        assert!(request.worktree.is_none());
    }

    #[test]
    fn pr_takes_precedence_over_the_base_and_issue_branch() {
        let mut request = CreateSessionRequest {
            worktree: Some(WorktreeOptions {
                base_ref: "develop".into(),
                ..Default::default()
            }),
            ..Default::default()
        };
        let draft = launch();
        assert_eq!(draft.configure(&mut request).unwrap().branch, "fix");
        let tree = request.worktree.as_mut().unwrap();
        assert_eq!(tree.branch, "fix");
        assert_eq!(tree.base_ref, "develop");
        tree.from_pr = "14".into();
        assert_eq!(draft.configure(&mut request).unwrap().branch, "fix");
        let tree = request.worktree.unwrap();
        assert_eq!(tree.from_pr, "14");
        assert!(tree.base_ref.is_empty() && tree.branch.is_empty());
    }

    #[test]
    fn creation_failure_keeps_the_issue_but_disconnect_invalidates_it() {
        let mut drafts = Drafts {
            launch: launch(),
            ..Default::default()
        };
        let mut request = CreateSessionRequest::default();
        drafts.launch.pending = drafts.launch.configure(&mut request);
        drafts.failed();
        assert!(drafts.launch.pending.is_none());
        assert!(drafts.launch.configure(&mut request).is_some());
        drafts.disconnect();
        assert!(drafts.launch.configure(&mut request).is_none());
    }
}
