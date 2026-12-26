//! Draft destinations share composer selection and focus rules.
use super::PaneContext;
use gpui::{App, Window};
use harness_wire::harness::agent::v1::PrepareIssueSessionResponse;

impl PaneContext {
    pub(super) fn attach(&self, path: &str, window: &mut Window, cx: &mut App) {
        self.append_draft(&format!("@{path} "), window, cx);
    }

    pub(super) fn append_draft(&self, text: &str, window: &mut Window, cx: &mut App) {
        let _ = self.shell.update(cx, |shell, cx| {
            if shell.can_navigate() && shell.selected.as_deref() == Some(&self.session_id) {
                shell.append_draft(text, window, cx);
                shell.focus_composer = true;
                cx.notify();
            }
        });
    }

    pub(super) fn new_draft(&self, text: &str, window: &mut Window, cx: &mut App) {
        self.new_folder_draft("", text, window, cx);
    }

    pub(super) fn new_issue_draft(
        &self,
        draft: PrepareIssueSessionResponse,
        window: &mut Window,
        cx: &mut App,
    ) {
        let _ = self
            .shell
            .update(cx, |shell, cx| shell.new_issue_draft(draft, window, cx));
    }

    pub(super) fn new_folder_draft(
        &self,
        folder: &str,
        text: &str,
        window: &mut Window,
        cx: &mut App,
    ) {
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
