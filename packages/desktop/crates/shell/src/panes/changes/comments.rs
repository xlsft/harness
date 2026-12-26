//! A comment goes directly to its session, independent of the main composer draft.
use std::{collections::HashMap, path::Path, sync::Arc};

use gpui::{
    Context, Div, Entity, Focusable, KeyDownEvent, Subscription, WeakEntity, Window, div,
    prelude::*, px,
};
use harness_actions::Service;
use harness_input::{Changed, Placeholder, Submit, TextInput};
use harness_locales::tt;
use harness_ui::{
    Diff, DiffAnchor, DiffAnnotations, Theme, button, column, keycap, list_action, pane,
    primary_shortcut, row,
};
use harness_wire::harness::agent::v1::{FileDiff, SendUserMessageRequest, SendUserMessageResponse};
use harness_workspace::review::Comment;
use uuid::Uuid;

use super::{super::Pane, Changes, Resource, threads::Threads};
use crate::attachments::Attachments;

#[derive(Default)]
pub(super) struct Comments {
    draft: Option<Draft>,
    outbox: Option<(WeakEntity<ReviewOutbox>, Subscription)>,
    threads: Threads,
    writable: bool,
}

// The session host owns delivery tasks. Dropping a pane only detaches its observer.
pub(crate) struct ReviewOutbox {
    log: String,
    pending: Vec<Delivery>,
}

impl ReviewOutbox {
    fn send(&mut self, id: &str, service: Service, cx: &mut Context<Self>) {
        let Some(delivery) = self.pending.iter_mut().find(|d| d.request.uuid == id) else {
            return;
        };
        if delivery.result.loading() || delivery.result.data().is_some() {
            return;
        }
        let request = delivery.request.clone();
        let uuid = request.uuid.clone();
        delivery.result.load(
            cx,
            move |this| {
                &mut this
                    .pending
                    .iter_mut()
                    .find(|d| d.request.uuid == uuid)
                    .expect("the resource cancels its task when removed")
                    .result
            },
            async move { service.send_user_message(request).await },
        );
    }
}

impl Comments {
    fn outbox(&self) -> Option<Entity<ReviewOutbox>> {
        self.outbox.as_ref()?.0.upgrade()
    }
}

struct Draft {
    path: String,
    anchor: DiffAnchor,
    input: Entity<TextInput>,
    reply: bool,
    _subscriptions: [Subscription; 2],
}

struct Delivery {
    request: SendUserMessageRequest,
    result: Resource<SendUserMessageResponse>,
    path: String,
    anchor: DiffAnchor,
    text: String,
}

fn relative<'a>(path: &'a str, cwd: &str) -> &'a str {
    Path::new(path)
        .strip_prefix(cwd)
        .ok()
        .and_then(Path::to_str)
        .unwrap_or(path)
}

impl Changes {
    pub(super) fn attach_outbox(&mut self, cx: &mut Context<Self>) {
        let Some(session) = self.ctx.session.as_ref() else {
            return;
        };
        // The parent is leased while constructing a pane. A deferred mount must still
        // refer to that exact session, even when the next host uses the same session ID.
        let Ok(Some(outbox)) = self.ctx.shell.update(cx, |shell, cx| {
            if !Arc::ptr_eq(shell.active.as_ref()?, session) {
                return None;
            }
            let session = session.read().ok()?;
            if session.id() != self.ctx.session_id {
                return None;
            }
            let outbox = shell.panes.review_outbox.get_or_insert_with(|| {
                cx.new(|_| ReviewOutbox {
                    log: session.log_id().to_owned(),
                    pending: Vec::new(),
                })
            });
            Some(outbox.clone())
        }) else {
            return;
        };
        let watch = cx.observe(&outbox, |this, _, cx| {
            this.reset_rows();
            cx.notify();
        });
        self.comments.outbox = Some((outbox.downgrade(), watch));
        cx.notify();
    }

    pub(super) fn sync_comments(&mut self, cx: &mut Context<Self>) {
        let comments = &mut self.comments;
        comments.writable = false;
        let Some(session) = self
            .ctx
            .session
            .as_ref()
            .and_then(|s| s.read().ok())
            .filter(|s| s.id() == self.ctx.session_id)
        else {
            return;
        };
        let Some(outbox) = comments.outbox() else {
            return;
        };
        comments.writable = session.writable() && session.info().is_some_and(|info| !info.archived);
        comments.threads.sync(&session);
        if outbox.read(cx).pending.is_empty() && outbox.read(cx).log == session.log_id() {
            return;
        }
        outbox.update(cx, |outbox, _| {
            if outbox.log != session.log_id() {
                outbox.pending.clear();
                outbox.log = session.log_id().to_owned();
                comments.draft = None;
                return;
            }
            outbox.pending.retain(|delivery| {
                !comments.threads.accepted(&delivery.request.uuid)
                    && !session
                        .queued()
                        .iter()
                        .any(|user| user.uuid == delivery.request.uuid)
            });
        });
    }

    fn start_comment(
        &mut self,
        path: String,
        anchor: DiffAnchor,
        reply: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if !self.comments.writable {
            return;
        }
        let input = cx.new(|cx| {
            if reply {
                TextInput::new(
                    Placeholder::Localized(|| tt("session.changes.review.reply")),
                    window,
                    cx,
                )
            } else {
                TextInput::new(
                    Placeholder::Localized(|| tt("session.changes.review.placeholder")),
                    window,
                    cx,
                )
                .submit_on_modifier()
            }
        });
        let _subscriptions = [
            cx.subscribe(&input, |this, _, _: &Submit, cx| this.submit_comment(cx)),
            cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify()),
        ];
        input.read(cx).focus_handle(cx).focus(window);
        self.comments.draft = Some(Draft {
            path,
            anchor,
            input,
            reply,
            _subscriptions,
        });
        self.reset_rows();
        cx.notify();
    }

    fn submit_comment(&mut self, cx: &mut Context<Self>) {
        self.sync_comments(cx);
        let Some(draft) = self
            .comments
            .draft
            .as_ref()
            .filter(|_| self.comments.writable)
        else {
            return;
        };
        let text = draft.input.read(cx).value().trim().to_owned();
        if text.is_empty() || draft.input.read(cx).composing() {
            return;
        }
        let Some(cwd) = self
            .ctx
            .session
            .as_ref()
            .and_then(|s| Some(s.read().ok()?.info()?.cwd.clone()))
        else {
            return;
        };
        let message = Comment {
            path: relative(&draft.path, &cwd),
            line: draft.anchor.line,
            code: &draft.anchor.code,
            sign: draft.anchor.sign,
            text: &text,
        }
        .message();
        let request = SendUserMessageRequest {
            session_id: self.ctx.session_id.clone(),
            uuid: Uuid::new_v4().to_string(),
            content: Attachments::default().content(message),
            ..Default::default()
        };
        let id = request.uuid.clone();
        let Some(outbox) = self.comments.outbox() else {
            return;
        };
        outbox.update(cx, |outbox, _| {
            outbox.pending.push(Delivery {
                request,
                path: draft.path.clone(),
                anchor: draft.anchor.clone(),
                text,
                result: Resource::default(),
            })
        });
        self.comments.draft = None;
        self.retry_comment(&id, cx);
    }

    fn retry_comment(&mut self, id: &str, cx: &mut Context<Self>) {
        self.sync_comments(cx);
        if !self.comments.writable {
            return;
        }
        let Some(outbox) = self.comments.outbox() else {
            return;
        };
        let service = self.ctx.service.clone();
        outbox.update(cx, |outbox, cx| outbox.send(id, service, cx));
        self.reset_rows();
    }

    pub(super) fn annotations(
        &self,
        file: &FileDiff,
        diff: &Diff,
        cx: &Context<Self>,
    ) -> DiffAnnotations {
        let theme = Theme::current();

        let owner = cx.weak_entity();
        let path = file.path.clone();
        let mut slots = DiffAnnotations::new(move |anchor, window, cx| {
            let _ = owner.update(cx, |this, cx| {
                this.start_comment(path.clone(), anchor, false, window, cx)
            });
        })
        .disabled(!self.comments.writable);
        if self.can_open(file, cx) {
            let ctx = self.ctx.clone();
            let path = file.path.clone();
            slots = slots.on_open(move |anchor, window, cx| {
                ctx.open_target(Pane::Files, &format!("{path}#L{}", anchor.line), window, cx)
            });
        }
        let cwd = self
            .ctx
            .session
            .as_ref()
            .and_then(|s| Some(s.read().ok()?.info()?.cwd.clone()))
            .unwrap_or_default();
        let label = relative(&file.path, &cwd);
        let mut groups = HashMap::<DiffAnchor, Vec<_>>::new();
        for (index, entry) in self
            .comments
            .threads
            .entries()
            .enumerate()
            .filter(|(_, entry)| entry.label == label || entry.label == file.path)
        {
            if let Some(anchor) = diff.locate(&entry.anchor) {
                groups.entry(anchor).or_default().push((index, entry));
            }
        }
        for (anchor, entries) in groups {
            let path = file.path.clone();
            let target = anchor.clone();
            let index = entries[0].0;
            let mut thread = block()
                .id(("review-thread", index))
                .debug_selector(move || format!("review-thread-{index}"))
                .border_l_2()
                .border_color(theme.accent);
            for (index, entry) in entries {
                thread = thread.child(
                    row()
                        .items_start()
                        .gap(px(8.))
                        .child(
                            div()
                                .w(px(40.))
                                .flex_none()
                                .text_size(px(11.))
                                .text_color(theme.muted)
                                .child(tt("session.changes.review.you")),
                        )
                        .child(div().flex_1().min_w_0().child(entry.text.clone())),
                );
                if !entry.reply.is_empty() || entry.streaming || entry.queued {
                    thread = thread.child(
                        row()
                            .items_start()
                            .gap(px(8.))
                            .child(
                                div()
                                    .w(px(40.))
                                    .flex_none()
                                    .text_size(px(11.))
                                    .text_color(theme.accent)
                                    .child(tt("common.label.agent")),
                            )
                            .child(
                                div()
                                    .id(("review-answer", index))
                                    .overflow_y_scroll()
                                    .flex_1()
                                    .min_w_0()
                                    .max_h(px(240.))
                                    .text_color(theme.text)
                                    .child(if entry.queued {
                                        tt("common.status.queued").to_owned()
                                    } else if entry.reply.is_empty() {
                                        tt("common.status.working").to_owned()
                                    } else {
                                        entry.reply.clone()
                                    }),
                            ),
                    );
                }
            }
            if self.comments.writable {
                thread = thread.child(
                    list_action(div().id("reply"))
                        .debug_selector(move || format!("review-reply-{index}"))
                        .ml(px(48.))
                        .py(px(3.))
                        .text_color(theme.muted)
                        .child(tt("session.changes.review.reply"))
                        .on_click(cx.listener(move |this, _, window, cx| {
                            this.start_comment(path.clone(), target.clone(), true, window, cx)
                        })),
                );
            }
            slots = slots.with(anchor, thread);
        }
        let outbox = self.comments.outbox();
        for (index, delivery) in outbox
            .iter()
            .flat_map(|entity| &entity.read(cx).pending)
            .enumerate()
            .filter(|(_, d)| d.path == file.path)
        {
            let id = delivery.request.uuid.clone();
            let mut pending = block()
                .id(("review-pending", index))
                .debug_selector(move || format!("review-pending-{index}"))
                .child(delivery.text.clone());
            if delivery.result.error().is_some() {
                pending = pending.child(
                    pane::retry(
                        tt("session.changes.review.unconfirmed"),
                        cx.listener(move |this, _, _, cx| this.retry_comment(&id, cx)),
                    )
                    .debug_selector(move || format!("review-failed-{index}")),
                );
            } else if delivery.result.loading() {
                pending = pending.child(harness_ui::loading_row(
                    ("review-sending", index),
                    tt("session.changes.review.sending"),
                ));
            } else {
                pending = pending.child(
                    div()
                        .text_color(theme.muted)
                        .child(tt("common.status.queued")),
                );
            }
            slots = slots.with(delivery.anchor.clone(), pending);
        }
        if let Some(draft) = self
            .comments
            .draft
            .as_ref()
            .filter(|draft| draft.path == file.path)
        {
            slots = slots.draft(draft.anchor.clone(), self.editor(draft, cx));
        }
        slots
    }

    fn cancel_comment(&mut self, cx: &mut Context<Self>) {
        self.comments.draft = None;
        self.reset_rows();
        cx.notify();
    }

    fn editor(&self, draft: &Draft, cx: &Context<Self>) -> Div {
        let theme = Theme::current();

        let disabled = !self.comments.writable || draft.input.read(cx).value().trim().is_empty();
        block()
            .border_1()
            .border_color(theme.accent)
            .on_key_down(cx.listener(|this, event: &KeyDownEvent, _, cx| {
                if event.keystroke.key == "escape" {
                    cx.stop_propagation();
                    this.cancel_comment(cx);
                }
            }))
            .child(draft.input.clone())
            .child(
                row()
                    .gap(px(6.))
                    .justify_end()
                    .when(!draft.reply, |row| {
                        row.child(primary_shortcut("↵")).child(keycap("Esc"))
                    })
                    .child(div().flex_1())
                    .child(
                        button("cancel-review", tt("common.action.cancel"))
                            .on_click(cx.listener(|this, _, _, cx| this.cancel_comment(cx))),
                    )
                    .child(
                        button(
                            "send-review",
                            if draft.reply {
                                tt("common.action.send")
                            } else {
                                tt("session.changes.review.comment")
                            },
                        )
                        .primary()
                        .disabled(disabled)
                        .on_click(cx.listener(|this, _, _, cx| this.submit_comment(cx))),
                    ),
            )
    }
}

fn block() -> Div {
    let theme = Theme::current();

    column()
        .w_full()
        .min_w_0()
        .flex_none()
        .px(px(12.))
        .py(px(8.))
        .gap(px(6.))
        .bg(theme.raised)
        .text_size(px(12.))
        .text_color(theme.strong)
}
