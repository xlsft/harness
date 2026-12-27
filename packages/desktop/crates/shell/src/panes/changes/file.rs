use gpui::{AnyElement, ClipboardItem, Context, Div, Entity, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{
    Diff, Theme, column, diff_stats, icon, icon_button, list_action, menu, menu_item, pane, row,
    tooltip,
};
use harness_wire::harness::agent::v1::{DiffBaseKind, FileDiff, FileDiffStatus, GitFileStatus};

use super::{
    super::{Pane, file_actions},
    Changes,
};

const LINES_STEP: usize = 1_000;

#[derive(Default)]
pub(super) struct Review {
    collapsed: Option<bool>,
    viewed: bool,
    extra: usize,
}

impl Review {
    pub(super) fn expand(&mut self) {
        self.collapsed = Some(false);
    }

    pub(super) fn collapsed(&self, large: bool) -> bool {
        self.collapsed.unwrap_or(large)
    }

    pub(super) fn toggle_viewed(&mut self) {
        self.viewed = !self.viewed;
        self.collapsed = Some(self.viewed);
    }

    pub(super) fn reset_limit(&mut self) {
        self.extra = 0;
    }
}

pub(super) fn patch(file: &FileDiff) -> Option<Diff> {
    Diff::from_hunks(file.hunks.iter().map(|hunk| {
        (
            hunk.old_start,
            hunk.old_lines,
            hunk.new_start,
            hunk.new_lines,
            hunk.lines.as_slice(),
            hunk.header.as_str(),
        )
    }))
}

// GPUI retires keyed state when a row leaves the virtual list. A lazy file
// response can change independently of its containing disk snapshot.
pub(super) fn mounted_patch<V: 'static>(
    file: &FileDiff,
    index: usize,
    listing_revision: u64,
    file_revision: u64,
    window: &mut Window,
    cx: &mut Context<V>,
) -> Entity<Option<Diff>> {
    window.with_element_namespace(("changes", cx.entity_id()), |window| {
        window.with_element_namespace(("listing", listing_revision), |window| {
            window.with_element_namespace(("file", index), |window| {
                window.use_keyed_state(("patch", file_revision), cx, |_, _| patch(file))
            })
        })
    })
}

pub(super) fn message(file: &FileDiff) -> Option<&'static str> {
    let document = file.path.rsplit_once('.').is_some_and(|(_, ext)| {
        matches!(
            ext.to_ascii_lowercase().as_str(),
            "docx"
                | "docm"
                | "dotx"
                | "dotm"
                | "xlsx"
                | "xlsm"
                | "xltx"
                | "xltm"
                | "pptx"
                | "pptm"
                | "potx"
                | "potm"
                | "ppsx"
                | "ppsm"
                | "pdf"
        )
    });
    match () {
        _ if file.binary && document => Some(tt("session.changes.file.unsupportedDocument")),
        _ if file.binary => Some(tt("session.changes.file.binary")),
        _ if file.too_large => Some(tt("session.changes.file.sizeLimit")),
        _ if !file.hunks.is_empty() => None,
        _ if document => Some(tt("session.changes.file.metadataOnly")),
        _ if file.status() == FileDiffStatus::Renamed => {
            Some(tt("session.changes.file.renameOnly"))
        }
        _ => Some(tt("session.changes.file.noLineChanges")),
    }
}

impl Changes {
    fn toggle(&mut self, path: &str, viewed: bool, cx: &mut Context<Self>) {
        let Some(data) = self.diff.data().or(self.history.data.as_ref()) else {
            return;
        };
        let Some(index) = data.files.iter().position(|file| file.path == path) else {
            return;
        };
        let file = &data.files[index];
        let review = self.review.entry(path.to_owned()).or_default();
        if viewed {
            review.toggle_viewed();
        } else {
            review.collapsed = Some(!review.collapsed(data.large));
        }
        if data.large
            && !review.collapsed(true)
            && !file.binary
            && !file.too_large
            && !self.patches.contains_key(path)
        {
            self.load_file(path.to_owned(), cx);
        }
        self.list.splice(index..index + 1, 1);
        cx.notify();
    }

    pub(super) fn can_open(&self, file: &FileDiff, cx: &Context<Self>) -> bool {
        self.local()
            && file.status() != FileDiffStatus::Deleted
            && self.ctx.can_open(Pane::Files, cx)
    }

    fn header(&self, index: usize, file: &FileDiff, collapsed: bool, cx: &Context<Self>) -> Div {
        let theme = Theme::current();

        let viewed = self
            .review
            .get(&file.path)
            .is_some_and(|review| review.viewed);
        let (status, color) = match file.status() {
            FileDiffStatus::Added => ("A", theme.ok),
            FileDiffStatus::Deleted => ("D", theme.bad),
            FileDiffStatus::Modified => ("M", theme.warn),
            FileDiffStatus::Renamed => ("R", theme.warn),
            FileDiffStatus::Unspecified => ("?", theme.muted),
        };
        let mut hint = if file.old_path.is_empty() {
            file.path.clone()
        } else {
            format!("{} → {}", file.old_path, file.path)
        };
        if self.base.kind() != DiffBaseKind::Commit
            && let Some(status) = self
                .status
                .data()
                .and_then(|status| status.files.get(&file.path))
                .and_then(|value| GitFileStatus::try_from(*value).ok())
        {
            let state = match status {
                GitFileStatus::Conflicted => Some(tt("git.status.conflicted")),
                GitFileStatus::Untracked => Some(tt("git.status.untracked")),
                _ => None,
            };
            if let Some(state) = state {
                hint.push_str(&format!(" · {state}"));
            }
        }
        let path = file.path.clone();
        let check = path.clone();
        let label = if file.display_path.is_empty() {
            &file.path
        } else {
            &file.display_path
        };
        let target = file.path.clone();
        let mut actions = menu(
            ("change-actions", index),
            icon_button(
                ("change-more", index),
                "more",
                tt("session.changes.file.actions"),
            )
            .size(13.)
            .hit_size(26.),
        )
        .items(file_actions::items(&self.ctx, &file.path, label));
        let loaded = self.patch(file);
        let copy_path = file.path.clone();
        actions = actions.item(
            menu_item(tt("session.changes.file.copyPatch"))
                .disabled(loaded.hunks.is_empty())
                .on_click(cx.listener(move |this, _, _, cx| {
                    let Some(file) = this
                        .listing()
                        .and_then(|data| data.files.iter().find(|item| item.path == copy_path))
                    else {
                        return;
                    };
                    if let Some(diff) = patch(this.patch(file)) {
                        let label = &file.display_path;
                        cx.write_to_clipboard(ClipboardItem::new_string(format!(
                            "--- a/{label}\n+++ b/{label}\n{diff}"
                        )));
                    }
                })),
        );
        row()
            .h(px(32.))
            .bg(theme.surface)
            .pr(px(6.))
            .border_b_1()
            .border_color(theme.line)
            .child(
                list_action(pane::item(("change", index)))
                    .debug_selector(move || format!("change-row-{index}"))
                    .flex_1()
                    .min_w_0()
                    .text_size(px(12.))
                    .tooltip(tooltip(hint))
                    .on_click(cx.listener(move |this, _, _, cx| this.toggle(&path, false, cx)))
                    .child(icon(
                        if collapsed { "right" } else { "down" },
                        12.,
                        theme.muted,
                    ))
                    .child(div().text_color(color).child(status))
                    .child(
                        div()
                            .min_w_0()
                            .flex_1()
                            .truncate()
                            .text_color(if viewed { theme.muted } else { theme.text })
                            .child(label.clone()),
                    )
                    .child(diff_stats(
                        file.additions.max(0) as usize,
                        file.deletions.max(0) as usize,
                    )),
            )
            .child(
                icon_button(
                    ("viewed", index),
                    "check",
                    if viewed {
                        tt("session.changes.review.markUnviewed")
                    } else {
                        tt("session.changes.review.markViewed")
                    },
                )
                .size(13.)
                .hit_size(26.)
                .selected(viewed)
                .on_click(cx.listener(move |this, _, _, cx| this.toggle(&check, true, cx))),
            )
            .when(self.can_open(file, cx), |row| {
                row.child(
                    icon_button(
                        ("change-open", index),
                        "arrow-up-right",
                        tt("common.action.open"),
                    )
                    .size(13.)
                    .hit_size(26.)
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.ctx.open_target(Pane::Files, &target, window, cx)
                    })),
                )
            })
            .child(actions)
    }

    pub(super) fn file_row(
        &self,
        index: usize,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> AnyElement {
        let Some(data) = self.listing() else {
            return div().into_any_element();
        };
        let Some(file) = data.files.get(index) else {
            return div().into_any_element();
        };
        let review = self.review.get(&file.path);
        let collapsed = review.map_or(data.large, |review| review.collapsed(data.large));
        let mut view = column()
            .id(("change-file", index))
            .child(self.header(index, file, collapsed, cx));
        if collapsed {
            return view.into_any_element();
        }
        if let Some(resource) = self.patches.get(&file.path) {
            if let Some(error) = resource.error() {
                let path = file.path.clone();
                return view
                    .child(pane::retry(
                        error.to_owned(),
                        cx.listener(move |this, _, _, cx| this.load_file(path.clone(), cx)),
                    ))
                    .into_any_element();
            }
            if resource.loading() {
                return view.child(pane::loading()).into_any_element();
            }
        }
        let file = self.patch(file);
        if let Some(message) = message(file) {
            return view
                .child(pane::section(message).px(px(12.)).py(px(8.)))
                .into_any_element();
        }
        let projected = if self.diff.data().is_some() {
            let revision = self
                .patches
                .get(&file.path)
                .map_or(0, |resource| resource.revision());
            mounted_patch(file, index, self.diff.revision(), revision, window, cx)
                .read(cx)
                .clone()
        } else {
            // Transcript fallback has no disk revision and can change during a turn.
            patch(file)
        };
        let Some(diff) = projected else {
            return view
                .child(pane::error(tt("changes.error.loadFile")))
                .into_any_element();
        };
        let limit = LINES_STEP + review.map_or(0, |review| review.extra);
        let hidden = diff.line_count().saturating_sub(limit);
        view = view.child(diff.annotated_prefix(
            ("change-body", index),
            self.mode,
            cx,
            limit,
            self.annotations(file, &diff, cx),
        ));
        if hidden != 0 {
            let path = file.path.clone();
            view = view.child(
                list_action(pane::item(("more-lines", index)))
                    .child(format_tt(
                        "session.changes.file.expandLines",
                        &[&hidden.min(LINES_STEP), &hidden],
                    ))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.review.entry(path.clone()).or_default().extra += LINES_STEP;
                        this.list.splice(index..index + 1, 1);
                        cx.notify();
                    })),
            );
        }
        view.into_any_element()
    }
}
