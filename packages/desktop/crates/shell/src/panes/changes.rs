//! Session-owned disk changes, with a comparison base local to each open pane.

mod comparison;
mod file;
#[cfg(test)]
mod tests;

use std::{cell::Cell, collections::HashMap, rc::Rc, time::Duration};

use gpui::{
    AnyView, App, Context, ListAlignment, ListState, Task, Timer, Window, div, list, prelude::*, px,
};
use harness_locales::{format_tt, tt};
use harness_ui::{DiffMode, Theme, diff_stats, pane, row, tooltip};
use harness_wire::harness::agent::v1::{
    DiffBase, DiffBaseKind, FileDiff, GetGitStatusRequest, GetGitStatusResponse,
    GetSessionDiffRequest, GetSessionDiffResponse, GetSessionFileDiffRequest,
    GetSessionFileDiffResponse, ListDiffBasesRequest, ListDiffBasesResponse,
};

use super::{PaneContext, resource::Resource};
use comparison::Filter;
use file::Review;

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let mut view = Changes {
            ctx,
            base: DiffBase {
                kind: DiffBaseKind::All.into(),
                ..Default::default()
            },
            bases: Resource::default(),
            status: Resource::default(),
            diff: Resource::default(),
            version: None,
            patches: HashMap::new(),
            review: HashMap::new(),
            list: ListState::new(0, ListAlignment::Top, px(120.)),
            mode: DiffMode::default(),
            filter: Filter::new(window, cx),
            timer: None,
            delay: Rc::default(),
        };
        if view.local() {
            view.refresh(cx);
        }
        view
    })
    .into()
}

struct Changes {
    ctx: PaneContext,
    base: DiffBase,
    bases: Resource<ListDiffBasesResponse>,
    status: Resource<GetGitStatusResponse>,
    diff: Resource<GetSessionDiffResponse>,
    version: Option<String>,
    patches: HashMap<String, Resource<GetSessionFileDiffResponse>>,
    review: HashMap<String, Review>,
    list: ListState,
    mode: DiffMode,
    filter: Filter,
    timer: Option<Task<()>>,
    delay: Rc<Cell<i32>>,
}

impl Changes {
    fn local(&self) -> bool {
        self.ctx
            .session
            .as_ref()
            .and_then(|session| {
                session.read().ok()?.info().map(|info| {
                    !info.remote && info.id == self.ctx.session_id && !info.id.is_empty()
                })
            })
            .unwrap_or(false)
    }

    fn refresh(&mut self, cx: &mut Context<Self>) {
        self.load_bases(cx);
        self.measure(cx);
    }

    fn load_bases(&mut self, cx: &mut Context<Self>) {
        if self.bases.loading() || !self.local() {
            return;
        }
        let ctx = self.ctx.clone();
        self.bases.refresh(cx, |this| &mut this.bases, async move {
            ctx.service
                .list_diff_bases(ListDiffBasesRequest {
                    session_id: ctx.session_id,
                })
                .await
        });
    }

    fn measure(&mut self, cx: &mut Context<Self>) {
        self.timer = None;
        if !self.local() {
            return;
        }
        let ctx = self.ctx.clone();
        let request = GetSessionDiffRequest {
            session_id: ctx.session_id,
            base: Some(self.base.clone()),
            if_none_match: self
                .diff
                .data()
                .map(|data| data.version.clone())
                .unwrap_or_default(),
        };
        let delay = self.delay.clone();
        self.diff.refresh_if_then(
            cx,
            |this| &mut this.diff,
            async move { ctx.service.get_session_diff(request).await },
            move |result| {
                if result.refresh_after_ms > 0 {
                    delay.set(result.refresh_after_ms);
                }
                !result.not_modified
            },
            Self::reconcile,
        );
    }

    fn select(&mut self, base: DiffBase, cx: &mut Context<Self>) {
        if self.base == base {
            cx.notify();
            return;
        }
        self.base = base;
        self.delay.set(0);
        self.diff.clear();
        self.status.clear();
        self.patches.clear();
        self.version = None;
        for review in self.review.values_mut() {
            review.reset_limit();
        }
        self.list.reset(0);
        self.measure(cx);
    }

    fn reconcile(&mut self, cx: &mut Context<Self>) {
        if !self.local() {
            return;
        }
        let Some(data) = self.diff.data() else { return };
        if self.version.as_ref() != Some(&data.version) {
            self.version = Some(data.version.clone());
            self.patches.clear();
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
            let ctx = self.ctx.clone();
            self.status
                .refresh(cx, |this| &mut this.status, async move {
                    ctx.service
                        .get_git_status(GetGitStatusRequest {
                            session_id: ctx.session_id,
                            path: String::new(),
                        })
                        .await
                });
            if data.large {
                let expanded: Vec<_> = data
                    .files
                    .iter()
                    .filter(|file| {
                        !file.binary
                            && !file.too_large
                            && self
                                .review
                                .get(&file.path)
                                .is_some_and(|review| !review.collapsed(true))
                    })
                    .map(|file| file.path.clone())
                    .collect();
                for path in expanded {
                    self.load_file(path, cx);
                }
            }
        }

        // The comparison service supplies its own cadence. Dropping the pane cancels the timer.
        let ms = self.delay.get();
        if self.timer.is_none() && !self.diff.loading() && self.diff.error().is_none() && ms > 0 {
            self.timer = Some(cx.spawn(async move |view, cx| {
                Timer::after(Duration::from_millis(ms as u64)).await;
                let _ = view.update(cx, |view, cx| view.measure(cx));
            }));
        }
    }

    fn load_file(&mut self, path: String, cx: &mut Context<Self>) {
        if !self.local() {
            return;
        }
        let ctx = self.ctx.clone();
        let request = GetSessionFileDiffRequest {
            session_id: ctx.session_id,
            path: path.clone(),
            base: Some(self.base.clone()),
        };
        self.patches.entry(path.clone()).or_default().load(
            cx,
            move |this| this.patches.entry(path).or_default(),
            async move {
                let expected = request.path.clone();
                let response = ctx.service.get_session_file_diff(request).await?;
                if response
                    .file
                    .as_ref()
                    .is_none_or(|file| file.path != expected)
                {
                    return Err(tt("changes.error.loadFile").into());
                }
                Ok(response)
            },
        );
    }

    fn patch<'a>(&'a self, file: &'a FileDiff) -> &'a FileDiff {
        self.patches
            .get(&file.path)
            .and_then(Resource::data)
            .and_then(|response| response.file.as_ref())
            .unwrap_or(file)
    }
}

impl Render for Changes {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let mut view = pane::frame(theme);
        if !self.local() {
            return view.child(pane::empty(
                "diff",
                tt("session.changes.empty"),
                tt("session.changes.remoteUnavailable"),
                theme,
            ));
        }
        view = view.child(self.toolbar(theme, cx));
        if let Some(error) = self
            .diff
            .error()
            .or_else(|| self.bases.error())
            .or_else(|| self.status.error())
        {
            view = view.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| {
                    this.version = None;
                    this.refresh(cx);
                }),
            ));
        }
        let Some(data) = self.diff.data() else {
            return view.when(self.diff.loading(), |view| view.child(pane::loading(theme)));
        };
        if data.files.is_empty() {
            return view.child(pane::empty(
                "diff",
                tt("session.changes.empty"),
                tt("session.changes.emptyHint"),
                theme,
            ));
        }
        view.child(
            row()
                .flex_none()
                .px(px(12.))
                .py(px(7.))
                .gap(px(9.))
                .bg(theme.surface)
                .border_b_1()
                .border_color(theme.line)
                .text_size(px(12.))
                .child(
                    div()
                        .flex_1()
                        .truncate()
                        .text_color(theme.strong)
                        .child(format_tt("session.changes.fileCount", &[&data.files.len()])),
                )
                .when(data.large, |row| {
                    row.child(
                        div()
                            .id("large-diff")
                            .tooltip(tooltip(tt("session.changes.largeDiffHint")))
                            .text_color(theme.muted)
                            .text_size(px(11.))
                            .child(tt("session.changes.largeDiff")),
                    )
                })
                .child(diff_stats(
                    data.additions.max(0) as usize,
                    data.deletions.max(0) as usize,
                    theme,
                )),
        )
        .when(data.truncated, |view| {
            view.child(pane::section(
                format_tt("session.changes.fileLimit", &[&data.files.len()]),
                theme,
            ))
        })
        .child(
            list(
                self.list.clone(),
                cx.processor(move |this, index, _, cx| this.file_row(index, theme, cx)),
            )
            .flex_1()
            .min_h_0()
            .w_full(),
        )
    }
}
