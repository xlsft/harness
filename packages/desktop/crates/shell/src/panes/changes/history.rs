//! Before the first disk response, replay the same edit declarations as the transcript.
use std::{collections::HashMap, path::Path};

use gpui::Context;
use harness_wire::harness::agent::v1::{
    FileDiff, FileDiffStatus, GetSessionDiffResponse, session_event::Event,
};
use harness_workspace::{Registry, ToolCall};

use super::Changes;

#[derive(Default)]
pub(super) struct History {
    log: String,
    cursor: usize,
    pub(super) data: Option<GetSessionDiffResponse>,
}

impl Changes {
    pub(super) fn project_history(&mut self, cx: &Context<Self>) {
        if self.diff.data().is_some() || self.base.kind() != super::DiffBaseKind::All {
            return;
        }
        let Some(session) = self
            .ctx
            .session
            .as_ref()
            .and_then(|session| session.read().ok())
        else {
            return;
        };
        let Some(info) = session.info().filter(|info| info.id == self.ctx.session_id) else {
            return;
        };
        let events = session.events();
        let history = &mut self.history;
        if history.data.is_some()
            && history.log == session.log_id()
            && events.get(history.cursor..).is_some_and(|tail| {
                !tail.iter().any(|event| {
                    matches!(
                        event.event,
                        Some(Event::ToolCallFinished(_) | Event::ToolCallStarted(_))
                    )
                })
            })
        {
            history.cursor = events.len();
            return;
        }
        let Some(registry) = self.ctx.registry(cx) else {
            return;
        };
        let data = group(
            &info.cwd,
            &registry,
            session
                .tools()
                .filter_map(|call| Some((call, registry.file_diff(call)?))),
        );
        history.log = session.log_id().to_owned();
        history.cursor = events.len();
        history.data = Some(data);
        drop(session);
        self.reset_rows();
    }

    pub(super) fn listing(&self) -> Option<&GetSessionDiffResponse> {
        self.diff.data().or(self.history.data.as_ref())
    }

    pub(super) fn reset_rows(&mut self) {
        let Some(data) = self.diff.data().or(self.history.data.as_ref()) else {
            return;
        };
        self.list
            .splice(0..self.list.item_count(), data.files.len());
        if let Some(target) = self.ctx.section.as_ref()
            && let Some((index, file)) = data
                .files
                .iter()
                .enumerate()
                .find(|(_, file)| file.path == *target || file.display_path == *target)
        {
            self.review.entry(file.path.clone()).or_default().expand();
            self.list.scroll_to_reveal_item(index);
            self.ctx.section = None;
        }
    }
}

fn group<'a>(
    cwd: &str,
    registry: &Registry,
    edits: impl Iterator<Item = (ToolCall<'a>, FileDiff)>,
) -> GetSessionDiffResponse {
    let mut data = GetSessionDiffResponse::default();
    let mut indexes = HashMap::new();
    let mut calls = Vec::<Vec<ToolCall>>::new();
    for (call, mut file) in edits {
        if file.path.is_empty() || file.hunks.is_empty() {
            continue;
        }
        let absolute = Path::new(cwd).join(&file.path);
        file.display_path = absolute
            .strip_prefix(cwd)
            .unwrap_or(&absolute)
            .to_string_lossy()
            .into_owned();
        file.path = absolute.to_string_lossy().into_owned();
        let index = *indexes.entry(file.path.clone()).or_insert(data.files.len());
        if let Some(existing) = data.files.get_mut(index) {
            existing.hunks.append(&mut file.hunks);
            if file.status() == FileDiffStatus::Deleted {
                existing.status = file.status;
            }
        } else {
            data.files.push(file);
            calls.push(Vec::new());
        }
        calls[index].push(call);
    }
    for (file, group) in data.files.iter_mut().zip(calls) {
        if let Some(hunks) = registry.net_patch(&group) {
            file.hunks = hunks;
        }
        file.additions = 0;
        file.deletions = 0;
        for line in file.hunks.iter().flat_map(|hunk| &hunk.lines) {
            match line.as_bytes().first() {
                Some(b'+') => file.additions += 1,
                Some(b'-') => file.deletions += 1,
                _ => {}
            }
        }
        data.additions += file.additions;
        data.deletions += file.deletions;
    }
    data.files.retain(|file| !file.hunks.is_empty());
    data.files_changed = data.files.len() as i32;
    data
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::FileDiffHunk;

    #[test]
    fn history_combines_edits_in_first_appearance_order() {
        let edits = [
            ("/repo/src/a", "+A"),
            ("/repo-other/b", "-B"),
            ("src/a", "-C"),
        ]
        .map(|(path, line)| {
            (
                ToolCall::default(),
                FileDiff {
                    path: path.into(),
                    hunks: vec![FileDiffHunk {
                        lines: vec![line.into()],
                        ..Default::default()
                    }],
                    ..Default::default()
                },
            )
        });
        let data = group("/repo", &Registry::default(), edits.into_iter());
        assert_eq!(
            (data.files_changed, data.additions, data.deletions),
            (2, 1, 2)
        );
        assert_eq!(data.files[0].display_path, "src/a");
        assert_eq!(data.files[0].hunks.len(), 2);
        assert_eq!(data.files[1].display_path, "/repo-other/b");
    }
}
