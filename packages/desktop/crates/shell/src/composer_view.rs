use super::{Command, Shell, folder::Picker};
use gpui::{Context, Div, Focusable, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_session::Session;
use harness_ui::{Theme, button, column, icon_button, keycap, primary_shortcut, row};
use harness_wire::harness::{agent::v1::RemoveQueuedMessageRequest, llm::v1::content_block::Block};

impl Shell {
    pub(super) fn composer(
        &self,
        session: Option<&Session>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let theme = Theme::current();

        let mut view = column().w_full().flex_none().pb(px(11.)).gap(px(7.));
        if let Some(active) = session {
            if !active.writable() {
                return view
                    .py_4()
                    .text_color(theme.muted)
                    .child(if active.caught_up() {
                        tt("session.status.readOnly")
                    } else {
                        tt("session.status.restoring")
                    });
            }
            view = view
                .children(self.attempt_banner(active, cx))
                .children(self.goal_banner(active, cx))
                .children(self.link_notice(cx))
                .children(self.render_decision(active, cx));
            if !active.queued().is_empty() {
                view = view.child(self.queued_messages(active, cx));
            }
        }
        view.capture_action(cx.listener(Self::mode_action))
            .capture_key_down(cx.listener(Self::mode_key))
            .children(self.mode_options(cx))
            .children(self.stop_feedback())
            .capture_action(cx.listener(Self::slash_action))
            .capture_key_down(cx.listener(Self::slash_key))
            .children(self.slash_menu(cx))
            .on_drop(cx.listener(|this, paths: &gpui::ExternalPaths, _, cx| {
                this.attach_files(Some(paths.paths().to_vec()), cx)
            }))
            .children(self.worktree_controls(cx))
            .children(self.attachment_list(cx))
            .child(self.message_box(session, window, cx))
            .child(self.composer_footer(session, cx))
    }

    fn attachment_list(&self, cx: &mut Context<Self>) -> Option<impl IntoElement> {
        let attachments = &self.drafts.attachments;
        if attachments.is_empty() && !attachments.loading() {
            return None;
        }
        Some(
            column()
                .id("attachments")
                .max_h(px(88.))
                .overflow_y_scroll()
                .children(attachments.names().enumerate().map(|(index, name)| {
                    row()
                        .gap_2()
                        .child(div().flex_1().truncate().child(name.to_owned()))
                        .child(
                            icon_button(
                                ("remove-attachment", index),
                                "close",
                                tt("composer.attachments.remove"),
                            )
                            .disabled(!self.can_attach())
                            .on_click(
                                cx.listener(move |this, _, _, cx| {
                                    this.remove_attachment(index, cx)
                                }),
                            ),
                        )
                }))
                .when(attachments.loading(), |list| {
                    list.child(harness_ui::loading_row(
                        "attachments-reading",
                        tt("composer.attachments.reading"),
                    ))
                }),
        )
    }

    fn queued_messages(&self, session: &Session, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        column()
            .id("queued")
            .overflow_y_scroll()
            .max_h(px(96.))
            .children(session.queued().iter().enumerate().map(|(i, message)| {
                let request = RemoveQueuedMessageRequest {
                    session_id: session.id().to_owned(),
                    uuid: message.uuid.clone(),
                };
                let text = message
                    .content
                    .iter()
                    .find_map(|block| match block.block.as_ref()? {
                        Block::Text(content) => Some(content.text.clone()),
                        _ => None,
                    })
                    .unwrap_or_else(|| tt("common.label.attachment").into());
                row()
                    .gap_2()
                    .child(
                        div()
                            .text_color(theme.muted)
                            .child(tt("common.status.queued")),
                    )
                    .child(div().flex_1().truncate().child(text))
                    .child(
                        button(("withdraw", i), tt("composer.queue.withdraw"))
                            .disabled(self.busy())
                            .on_click(cx.listener(move |this, _, _, cx| {
                                this.resolve(Command::Withdraw(request.clone()), cx)
                            })),
                    )
            }))
    }

    fn message_box(
        &self,
        session: Option<&Session>,
        window: &Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let theme = Theme::current();

        let editor = self.editor.read(cx);
        let focused = editor.focus_handle(cx).is_focused(window);
        let running = session.filter(|active| active.turn_running());
        let sending = self.drafts.sending();
        let enabled = self.can_send(session, cx);
        let empty = editor.value().trim().is_empty() && self.drafts.attachments.is_empty();
        let label = if sending {
            tt("composer.status.sending")
        } else if empty {
            tt("composer.input.emptyHint")
        } else if !enabled {
            tt("common.status.busyRetry")
        } else if self.drafts.mode.shell() {
            tt("composer.shell.run")
        } else if running.is_some() {
            tt("composer.action.enqueue")
        } else {
            tt("common.action.send")
        };
        let mut field = row()
            .debug_selector(|| "composer".into())
            .w_full()
            .min_h(px(44.))
            .gap(px(4.))
            .px(px(8.))
            .py(px(7.))
            .bg(theme.surface)
            .border_1()
            .border_color(if let Some(color) = self.drafts.mode.color() {
                color
            } else if focused {
                theme.divider
            } else {
                theme.line_strong
            })
            .rounded(px(10.));
        if self.dictation.active() {
            return self.dictation_view(field, cx);
        }
        field = field
            .children(self.mode_badge(cx))
            .when(self.drafts.mode.normal(), |field| {
                field.child(
                    icon_button("add", "plus", tt("composer.attachments.add"))
                        .disabled(!self.can_attach())
                        .on_click(cx.listener(|this, _, _, cx| this.attach_files(None, cx))),
                )
            })
            .child(div().flex_1().min_w_0().child(self.editor.clone()));
        if self.drafts.mode.normal() && running.is_none() && !editor.value().contains('\n') {
            field = field.child(self.dictation_button(cx));
        }
        if running.is_none() || !empty {
            let mut send = icon_button("send", if sending { "loading" } else { "up" }, label)
                .primary()
                .disabled(!enabled)
                .on_click(cx.listener(|this, _, _, cx| this.send(cx)));
            if running.is_none()
                && let Some(fill) = self.drafts.mode.color()
            {
                send = send.primary_fill(fill);
                if self.drafts.mode.shell() {
                    send = send.color(gpui::black().into());
                }
            }
            field = field.child(send);
        }
        if let Some(active) = running {
            let id = active.id().to_owned();
            field = field.child(
                icon_button("interrupt", "stop", tt("session.turn.interrupt"))
                    .size(13.)
                    .color(theme.strong)
                    .disabled(self.busy())
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.resolve(Command::Interrupt(id.clone()), cx)
                    })),
            );
        }
        self.dictation_feedback(field)
    }

    fn composer_footer(&self, session: Option<&Session>, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let mut left = row().flex_1().min_w_0().overflow_hidden().gap(px(10.));
        if let Some(active) = session {
            if !active.turn_running() {
                left = left.child(key_hint(keycap("↵"), tt("composer.shortcut.send")));
            }
            left = left.child(key_hint(
                primary_shortcut("↵"),
                tt("composer.shortcut.enqueue"),
            ));
        } else {
            left = left
                .child(self.environment_picker(Picker::Compact, cx))
                .child(self.folder_picker(Picker::Compact, cx));
        }
        let footer = row()
            .w_full()
            .h(px(24.))
            .gap(px(12.))
            .px(px(8.))
            .text_size(px(11.5))
            .text_color(theme.muted)
            .whitespace_nowrap()
            .child(left);
        footer.child(self.session_controls(session.and_then(Session::info), cx))
    }
}

pub(super) fn key_hint(keys: Div, label: &'static str) -> Div {
    row().gap(px(4.)).flex_none().child(keys).child(label)
}
