//! Preview a server checkpoint before changing the session or its tracked files.

#[cfg(test)]
mod tests;

use gpui::{AnyElement, AnyView, App, Context, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_session::Session;
use harness_ui::{Theme, button, icon, icon_button, list_action, pane, row, tooltip};
use harness_wire::harness::agent::v1::{
    Checkpoint, ListCheckpointsRequest, ListCheckpointsResponse, RewindRequest, Rewound,
    SessionFeature, SessionStatus, rewind_request::Mode,
};

use super::{PaneContext, resource::Resource};

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|_| Checkpoints {
        ctx,
        list: Resource::default(),
        rewind: Resource::default(),
        preview: None,
        revision: None,
    })
    .into()
}

struct Checkpoints {
    ctx: PaneContext,
    list: Resource<ListCheckpointsResponse>,
    rewind: Resource<Rewound>,
    preview: Option<RewindRequest>,
    revision: Option<(String, usize)>,
}

fn revision(session: &Session, id: &str) -> Option<(String, usize)> {
    let info = session.info()?;
    if id.is_empty()
        || session.id() != id
        || !session.writable()
        || session.turn_running()
        || info.archived
        || !matches!(info.status(), SessionStatus::Idle | SessionStatus::Error)
        || info
            .unsupported_features()
            .any(|feature| feature == SessionFeature::Rewind)
    {
        return None;
    }
    Some((session.log_id().to_owned(), session.events().len()))
}

fn allows(point: &Checkpoint, mode: Mode) -> bool {
    !point.id.is_empty()
        && match mode {
            Mode::Conversation => true,
            Mode::Code | Mode::CodeAndConversation => point.has_code_changes,
            _ => false,
        }
}

fn effects(mode: Mode) -> &'static str {
    match mode {
        Mode::Code => tt("session.checkpoints.filesEffect"),
        Mode::CodeAndConversation => tt("session.checkpoints.combinedEffect"),
        Mode::Conversation => tt("session.checkpoints.conversationEffect"),
        _ => unreachable!("unsupported modes never enter the preview"),
    }
}

fn acknowledged(request: &RewindRequest, result: &Rewound) -> bool {
    result.checkpoint_id == request.checkpoint_id && result.mode == request.mode
}

impl Checkpoints {
    fn refresh(&mut self, cx: &mut Context<Self>) {
        if !self.rewind.loading() {
            self.rewind.clear();
            self.load(cx);
        }
    }

    fn current(&self) -> Option<(String, usize)> {
        let session = self.ctx.session.as_ref()?.read().ok()?;
        revision(&session, &self.ctx.session_id)
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        if self.rewind.loading() {
            return;
        }
        self.preview = None;
        self.revision = self.current();
        if self.revision.is_none() {
            self.list.clear();
            cx.notify();
            return;
        }
        let service = self.ctx.service.clone();
        let request = ListCheckpointsRequest {
            session_id: self.ctx.session_id.clone(),
        };
        self.list.load(cx, |this| &mut this.list, async move {
            service.list_checkpoints(request).await
        });
    }

    fn select(&mut self, index: usize, cx: &mut Context<Self>) {
        let Some(point) = self
            .list
            .data()
            .and_then(|list| list.checkpoints.get(index))
        else {
            return;
        };
        if self.rewind.loading() || point.id.is_empty() || self.revision != self.current() {
            cx.notify();
            return;
        }
        self.rewind.clear();
        self.preview = Some(RewindRequest {
            session_id: self.ctx.session_id.clone(),
            checkpoint_id: point.id.clone(),
            mode: if point.has_code_changes {
                Mode::CodeAndConversation
            } else {
                Mode::Conversation
            } as i32,
            ..Default::default()
        });
        cx.notify();
    }

    fn selected(&self) -> Option<(&Checkpoint, Mode)> {
        let request = self.preview.as_ref()?;
        let point = self
            .list
            .data()?
            .checkpoints
            .iter()
            .find(|point| point.id == request.checkpoint_id)?;
        allows(point, request.mode()).then_some((point, request.mode()))
    }

    fn confirm(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.rewind.loading()
            || self.selected().is_none()
            || self.revision.is_none()
            || self.revision != self.current()
        {
            cx.notify();
            return;
        }
        let Some(request) = self.preview.take() else {
            return;
        };
        let service = self.ctx.service.clone();
        let handle = window.window_handle();
        self.rewind.load_then(
            cx,
            |this| &mut this.rewind,
            async move {
                let result = service.rewind(request.clone()).await?.result;
                result
                    .filter(|result| acknowledged(&request, result))
                    .ok_or_else(|| tt("session.checkpoints.verificationFailed").into())
            },
            move |this, cx| {
                if let Some(result) = this.rewind.data()
                    && matches!(
                        result.mode(),
                        Mode::Conversation | Mode::CodeAndConversation
                    )
                    && !result.restored_prompt.is_empty()
                {
                    let _ = handle.update(cx, |_, window, cx| {
                        this.ctx.append_draft(&result.restored_prompt, window, cx)
                    });
                }
                this.load(cx);
            },
        );
    }

    fn preview(
        &self,
        point: &Checkpoint,
        selected: Mode,
        theme: Theme,
        cx: &Context<Self>,
    ) -> impl IntoElement {
        let choices = [
            (
                Mode::CodeAndConversation,
                tt("session.checkpoints.restoreBoth"),
            ),
            (
                Mode::Conversation,
                tt("session.checkpoints.restoreConversation"),
            ),
            (Mode::Code, tt("session.checkpoints.restoreFiles")),
        ];
        pane::body("rewind-preview", theme)
            .child(pane::section(point.created_at.clone(), theme))
            .child(
                div()
                    .text_color(theme.strong)
                    .child(point.prompt_preview.clone()),
            )
            .children(
                choices
                    .into_iter()
                    .filter(|(mode, _)| allows(point, *mode))
                    .map(|(mode, label)| {
                        list_action(pane::item(("rewind-mode", mode as usize), theme), theme)
                            .child(icon(
                                if selected == mode { "check" } else { "dot" },
                                14.,
                                theme.muted,
                            ))
                            .tooltip(tooltip(label))
                            .child(div().min_w_0().truncate().child(label))
                            .on_click(cx.listener(move |this, _, _, cx| {
                                if let Some(request) = &mut this.preview {
                                    request.set_mode(mode);
                                    cx.notify();
                                }
                            }))
                    }),
            )
            .child(div().text_color(theme.warn).child(effects(selected)))
            .child(
                row()
                    .gap(px(8.))
                    .child(
                        button("cancel-rewind", tt("common.action.cancel"), theme).on_click(
                            cx.listener(|this, _, _, cx| {
                                this.preview = None;
                                cx.notify();
                            }),
                        ),
                    )
                    .child(
                        button("confirm-rewind", tt("session.checkpoints.rewind"), theme)
                            .color(theme.bad)
                            .on_click(cx.listener(|this, _, window, cx| this.confirm(window, cx))),
                    ),
            )
    }

    fn content(
        &self,
        theme: Theme,
        current: Option<(String, usize)>,
        cx: &Context<Self>,
    ) -> AnyElement {
        if self.list.loading() || self.rewind.loading() {
            return pane::loading(theme).into_any_element();
        }
        if let Some(error) = self.rewind.error().or(self.list.error()) {
            // A lost reply does not mean the server rejected the rewind. Retry only the read.
            return pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.refresh(cx)),
            )
            .into_any_element();
        }
        if current.is_none() {
            return pane::empty(
                "history",
                tt("session.checkpoints.unavailable"),
                tt("session.checkpoints.requirements"),
                theme,
            )
            .into_any_element();
        }
        if self.revision != current {
            return pane::retry(
                tt("session.checkpoints.stale"),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            )
            .into_any_element();
        }
        if let Some((point, mode)) = self.selected() {
            return self.preview(point, mode, theme, cx).into_any_element();
        }
        let Some(list) = self.list.data().filter(|list| !list.checkpoints.is_empty()) else {
            return pane::empty(
                "history",
                tt("session.checkpoints.empty"),
                tt("session.checkpoints.emptyHint"),
                theme,
            )
            .into_any_element();
        };
        pane::body("checkpoint-list", theme)
            .children(
                list.checkpoints
                    .iter()
                    .enumerate()
                    .rev()
                    .map(|(index, point)| {
                        let label = if point.prompt_preview.is_empty() {
                            tt("session.checkpoints.messageFallback")
                        } else {
                            &point.prompt_preview
                        };
                        let hint = if point.has_code_changes {
                            tt("session.checkpoints.trackedChanges")
                        } else {
                            tt("session.checkpoints.noTrackedChanges")
                        };
                        let item = pane::item(("checkpoint", index), theme)
                            .tooltip(tooltip(format!(
                                "{}\n{}\n{}",
                                label, point.created_at, hint
                            )))
                            .child(icon(
                                if point.has_code_changes {
                                    "diff"
                                } else {
                                    "history"
                                },
                                14.,
                                theme.muted,
                            ))
                            .child(div().min_w_0().flex_1().truncate().child(label.to_owned()))
                            .child(icon("right", 12., theme.muted));
                        if point.id.is_empty() {
                            return item;
                        }
                        list_action(item, theme)
                            .on_click(cx.listener(move |this, _, _, cx| this.select(index, cx)))
                    }),
            )
            .into_any_element()
    }
}

impl Render for Checkpoints {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let current = self.current();
        if self.revision != current
            && self.preview.is_none()
            && !self.rewind.loading()
            && self.rewind.error().is_none()
            && self.list.error().is_none()
        {
            self.load(cx);
        }
        pane::frame(theme)
            .child(
                pane::toolbar(theme)
                    .child(
                        icon_button(
                            "refresh-checkpoints",
                            "refresh",
                            tt("common.action.refresh"),
                            theme,
                        )
                        .disabled(self.list.loading() || self.rewind.loading())
                        .on_click(cx.listener(|this, _, _, cx| this.refresh(cx))),
                    )
                    .when_some(self.rewind.data(), |bar, result| {
                        bar.child(format_tt(
                            "session.checkpoints.restoreSummary",
                            &[&result.files_restored, &result.files_skipped],
                        ))
                    }),
            )
            .child(self.content(theme, current, cx))
    }
}
