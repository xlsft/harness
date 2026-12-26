//! A comment goes directly to its session, independent of the main composer draft.
use std::{collections::HashMap, path::Path};

use gpui::{
    Context, Div, Entity, Focusable, KeyDownEvent, Subscription, Window, div, prelude::*, px,
};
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
    pending: Vec<Delivery>,
    threads: Threads,
    writable: bool,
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
    pub(super) fn sync_comments(&mut self) {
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
        comments.writable = session.writable() && session.info().is_some_and(|info| !info.archived);
        comments.threads.sync(&session);
        comments.pending.retain(|delivery| {
            !comments.threads.accepted(&delivery.request.uuid)
                && !session
                    .queued()
                    .iter()
                    .any(|user| user.uuid == delivery.request.uuid)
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
        self.sync_comments();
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
        self.comments.pending.push(Delivery {
            request,
            path: draft.path.clone(),
            anchor: draft.anchor.clone(),
            text,
            result: Resource::default(),
        });
        self.comments.draft = None;
        self.retry_comment(&id, cx);
    }

    fn retry_comment(&mut self, id: &str, cx: &mut Context<Self>) {
        self.sync_comments();
        if !self.comments.writable {
            return;
        }
        let Some(delivery) = self
            .comments
            .pending
            .iter_mut()
            .find(|d| d.request.uuid == id)
        else {
            return;
        };
        if delivery.result.loading() || delivery.result.data().is_some() {
            return;
        }
        let service = self.ctx.service.clone();
        let request = delivery.request.clone();
        let uuid = request.uuid.clone();
        delivery.result.load(
            cx,
            move |this| {
                &mut this
                    .comments
                    .pending
                    .iter_mut()
                    .find(|d| d.request.uuid == uuid)
                    .expect("the resource cancels its task when removed")
                    .result
            },
            async move { service.send_user_message(request).await },
        );
        self.reset_rows();
    }

    pub(super) fn annotations(
        &self,
        file: &FileDiff,
        diff: &Diff,
        theme: Theme,
        cx: &Context<Self>,
    ) -> DiffAnnotations {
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
            let mut thread = block(theme)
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
                    list_action(div().id("reply"), theme)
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
        for (index, delivery) in self
            .comments
            .pending
            .iter()
            .enumerate()
            .filter(|(_, d)| d.path == file.path)
        {
            let id = delivery.request.uuid.clone();
            let mut pending = block(theme)
                .id(("review-pending", index))
                .debug_selector(move || format!("review-pending-{index}"))
                .child(delivery.text.clone());
            if delivery.result.error().is_some() {
                pending = pending.child(pane::retry(
                    tt("session.changes.review.unconfirmed"),
                    theme,
                    cx.listener(move |this, _, _, cx| this.retry_comment(&id, cx)),
                ));
            } else {
                pending = pending.child(div().text_color(theme.muted).child(
                    if delivery.result.loading() {
                        tt("session.changes.review.sending")
                    } else {
                        tt("common.status.queued")
                    },
                ));
            }
            slots = slots.with(delivery.anchor.clone(), pending);
        }
        if let Some(draft) = self
            .comments
            .draft
            .as_ref()
            .filter(|draft| draft.path == file.path)
        {
            slots = slots.draft(draft.anchor.clone(), self.editor(draft, theme, cx));
        }
        slots
    }

    fn cancel_comment(&mut self, cx: &mut Context<Self>) {
        self.comments.draft = None;
        self.reset_rows();
        cx.notify();
    }

    fn editor(&self, draft: &Draft, theme: Theme, cx: &Context<Self>) -> Div {
        let disabled = !self.comments.writable || draft.input.read(cx).value().trim().is_empty();
        block(theme)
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
                        row.child(primary_shortcut("↵", theme))
                            .child(keycap("Esc", theme))
                    })
                    .child(div().flex_1())
                    .child(
                        button("cancel-review", tt("common.action.cancel"), theme)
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
                            theme,
                        )
                        .primary()
                        .disabled(disabled)
                        .on_click(cx.listener(|this, _, _, cx| this.submit_comment(cx))),
                    ),
            )
    }
}

fn block(theme: Theme) -> Div {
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
