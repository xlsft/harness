use gpui::{Context, Div, Focusable, Window, div, prelude::*, px, relative};
use harness_input::{Changed, Placeholder, Submit, TextInput};
use harness_locales::{format_tt, tt};
use harness_transcript::{message_quote, message_text, user_bubble};
use harness_ui::{Theme, column, copy_button, icon, icon_button, pane, row, spinner};
use harness_wire::harness::agent::v1::SideChatMessage;
use harness_workspace::tokens;

use super::chat::Chat;
use crate::controls::{effort_items, effort_label, fit_effort, model_items, picker};

fn metadata(message: &SideChatMessage) -> String {
    let mut label = message.model.clone();
    if let Some(usage) = message.usage {
        let total = usage
            .input_tokens
            .saturating_add(usage.output_tokens)
            .saturating_add(usage.cache_read_input_tokens)
            .saturating_add(usage.cache_creation_input_tokens);
        if !label.is_empty() {
            label.push_str(" · ");
        }
        label.push_str(&format_tt("common.usage.tokensShort", &[&tokens(total)]));
    }
    label
}

fn message(index: usize, message: &SideChatMessage, theme: Theme) -> Div {
    if message.role == "user" {
        return row().flex_none().justify_end().child(
            user_bubble(theme)
                .max_w(relative(0.85))
                .px(px(11.))
                .py(px(8.))
                .gap(px(6.))
                .when(!message.quote.is_empty(), |bubble| {
                    bubble.child(message_quote(&message.quote, theme))
                })
                .child(message.text.clone()),
        );
    }
    column()
        .gap(px(8.))
        .flex_none()
        .when(!message.text.is_empty(), |view| {
            view.child(message_text(
                ("side-markdown", index),
                &message.text,
                &theme,
            ))
        })
        .when(!message.error.is_empty(), |view| {
            view.child(
                div()
                    .text_size(px(12.))
                    .text_color(theme.bad)
                    .child(tt("session.sideChat.answerFailed")),
            )
        })
        .when(message.error.is_empty() && message.stopped, |view| {
            view.child(
                div()
                    .text_size(px(11.))
                    .text_color(theme.muted)
                    .child(tt("common.status.stopped")),
            )
        })
        .when(!message.text.is_empty(), |view| {
            let text = message.text.clone();
            view.child(
                row()
                    .gap(px(4.))
                    .text_size(px(11.))
                    .text_color(theme.muted)
                    .child(copy_button(
                        ("copy-side-message", index),
                        "copy",
                        tt("common.action.copy"),
                        theme,
                        move || text.clone(),
                    ))
                    .child(div().flex_1())
                    .child(metadata(message)),
            )
        })
}

impl Chat {
    fn selectors(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let footer = row()
            .gap(px(2.))
            .min_w_0()
            .text_size(px(11.))
            .text_color(theme.muted)
            .child(
                div()
                    .min_w_0()
                    .flex_1()
                    .truncate()
                    .child(tt("session.sideChat.readOnly")),
            );
        let Some(profile) = self.ctx.profile(cx) else {
            return footer;
        };
        let (model, effort) = self.settings();
        let locked = self.saving() || self.stream.is_some();
        let choices = model_items(&profile.models, &model, false, cx, Self::change_model);
        let footer = footer.child(picker(
            "side-model",
            &model,
            tt("session.sideChat.model"),
            choices,
            locked,
            theme,
        ));
        let Some(selected) = profile.models.iter().find(|m| m.id == model) else {
            return footer;
        };
        let Some(level) = fit_effort(effort, selected) else {
            return footer;
        };
        let choices = effort_items(selected, Some(level), cx, Self::change_effort);
        footer.child(picker(
            "side-effort",
            effort_label(level),
            tt("session.sideChat.effort"),
            choices,
            locked,
            theme,
        ))
    }

    fn composer(&mut self, theme: Theme, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let answering = self.stream.is_some();
        let pending = self.saving();
        let mut composer = column()
            .px(px(12.))
            .pt(px(10.))
            .pb(px(12.))
            .gap(px(6.))
            .flex_none()
            .when_some(self.error.as_deref().or(self.save.error()), |view, text| {
                view.child(div().text_color(theme.bad).child(text.to_owned()))
            })
            .when(!self.quote.is_empty(), |view| {
                view.child(
                    row()
                        .gap(px(8.))
                        .bg(theme.hover)
                        .p(px(8.))
                        .child(icon("quote", 13., theme.accent))
                        .child(
                            message_quote(&self.quote, theme)
                                .flex_1()
                                .border_color(theme.accent),
                        )
                        .child(
                            icon_button(
                                "remove-quote",
                                "close",
                                tt("session.sideChat.removeQuote"),
                                theme,
                            )
                            .disabled(answering || pending)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.quote.clear();
                                cx.notify();
                            })),
                        ),
                )
            });
        let bar = row().gap(px(8.)).min_h(px(42.));
        let bar = if answering {
            bar.child(spinner("answer-pending", 14., theme.accent))
                .child(
                    div()
                        .flex_1()
                        .text_color(theme.muted)
                        .child(tt("session.sideChat.answering")),
                )
                .child(
                    icon_button("stop-side-chat", "stop", tt("common.action.stop"), theme)
                        .primary()
                        .hit_size(26.)
                        .disabled(self.stop.loading() || self.stop.data().is_some())
                        .on_click(cx.listener(|this, _, _, cx| this.stop(cx))),
                )
        } else if pending {
            bar.child(spinner("saving-chat", 14., theme.accent))
                .child(tt("common.status.loading"))
        } else {
            let input = self.input.get_or_insert_with(|| {
                let input = cx.new(|cx| {
                    TextInput::single_line(
                        Placeholder::Localized(|| tt("session.sideChat.placeholder")),
                        window,
                        cx,
                    )
                });
                cx.subscribe(&input, |this, _, _: &Submit, cx| this.send(cx))
                    .detach();
                cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify())
                    .detach();
                input
            });
            if std::mem::take(&mut self.focus_input) {
                window.focus(&input.read(cx).focus_handle(cx));
            }
            let empty = input.read(cx).value().trim().is_empty();
            bar.child(div().flex_1().min_w_0().child(input.clone()))
                .child(
                    icon_button("send-side-chat", "enter", tt("common.action.send"), theme)
                        .hit_size(26.)
                        .disabled(empty)
                        .on_click(cx.listener(|this, _, _, cx| this.send(cx))),
                )
        };
        composer = composer.child(bar);
        composer.child(self.selectors(theme, cx))
    }
}

impl Render for Chat {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let frame = pane::frame(theme);
        if self.history.loading() {
            return frame.child(pane::loading(theme));
        }
        if let Some(error) = self.history.error() {
            return frame.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        let frame = if self.messages.is_empty() {
            frame.child(pane::empty(
                "",
                tt("session.sideChat.empty"),
                tt("session.sideChat.emptyHint"),
                theme,
            ))
        } else {
            frame.child(
                pane::body("side-thread", theme)
                    .px(px(16.))
                    .py(px(18.))
                    .gap(px(14.))
                    .text_size(px(13.))
                    .line_height(px(20.8))
                    .track_scroll(&self.scroll)
                    .children(
                        self.messages
                            .iter()
                            .enumerate()
                            .map(|(index, item)| message(index, item, theme)),
                    )
                    .when_some(self.partial.as_ref(), |thread, text| {
                        thread.child(message_text("stream-answer", text, &theme))
                    }),
            )
        };
        frame.child(self.composer(theme, window, cx))
    }
}
