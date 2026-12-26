use gpui::{Context, Div, SharedString, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, button, column, icon, list_action, row, spinner, tooltip};
use harness_wire::harness::agent::v1::{InboxItem, respond_to_permission_request::Decision};

use super::{Inbox, actions::Write, text};

impl Inbox {
    pub(super) fn card(
        &self,
        item: &InboxItem,
        theme: Theme,
        cx: &Context<Self>,
    ) -> impl IntoElement + use<> {
        let title = if item.title.is_empty() {
            &item.session_id
        } else {
            &item.title
        };
        let mark = Write::mark(item);
        let reading = self.busy(&mark.lock(item));
        let open = || {
            let id = item.session_id.clone();
            let unread = item.unread;
            let key = mark.lock(item);
            let request = mark.clone();
            cx.listener(move |this, _, window, cx| {
                if unread {
                    this.write(key.clone(), request.clone(), true, window, cx);
                } else {
                    this.ctx.open_session(&id, cx);
                }
            })
        };
        let heading = row()
            .id("title")
            .min_w_0()
            .gap(px(8.))
            .when(item.unread, |heading| {
                heading.child(
                    div()
                        .id("unread")
                        .size(px(6.))
                        .rounded_full()
                        .flex_none()
                        .bg(theme.accent)
                        .tooltip(tooltip(tt("inbox.status.unread"))),
                )
            })
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .text_color(theme.strong)
                    .font_weight(gpui::FontWeight::MEDIUM)
                    .child(title.clone()),
            )
            .when(!reading, |heading| {
                list_action(heading, theme).on_click(open())
            });

        let name = text::device(item);
        let hint = if item.device_id.is_empty() {
            name.clone()
        } else {
            format!("{name} · {}", item.device_id)
        };
        let device = row()
            .id("device")
            .gap(px(6.))
            .min_w_0()
            .flex_1()
            .tooltip(tooltip(hint))
            .child(icon(
                if item.remote { "server" } else { "monitor" },
                13.,
                theme.muted,
            ))
            .child(
                div()
                    .truncate()
                    .min_w_0()
                    .text_color(theme.muted)
                    .child(name),
            );

        let replies = Write::replies(item);
        column()
            .id(SharedString::from(item.session_id.clone()))
            .rounded(px(10.))
            .mb(px(8.))
            .gap(px(8.))
            .px(px(16.))
            .py(px(12.))
            .bg(theme.surface)
            .child(heading)
            .child(self.description(item, theme, cx))
            .when(!item.agents.is_empty(), |card| {
                card.child(
                    row().flex_wrap().gap(px(6.)).children(
                        item.agents
                            .iter()
                            .skip(item.agents.len().saturating_sub(4))
                            .map(|agent| {
                                div()
                                    .rounded(px(4.))
                                    .px(px(6.))
                                    .bg(theme.ground)
                                    .text_color(theme.muted)
                                    .child(agent.name.clone())
                            }),
                    ),
                )
            })
            .when(!replies.is_empty(), |card| {
                card.child(
                    row()
                        .flex_wrap()
                        .gap(px(6.))
                        .children(replies.into_iter().enumerate().map(
                            |(index, (label, write))| {
                                self.action(index, label, write, item, theme, cx)
                            },
                        )),
                )
            })
            .child(
                row()
                    .flex_wrap()
                    .gap(px(6.))
                    .justify_end()
                    .child(device)
                    .when_some(Write::stop(item), |bar, stop| {
                        bar.child(self.action(
                            0,
                            tt("common.action.stop").into(),
                            stop,
                            item,
                            theme,
                            cx,
                        ))
                    })
                    .child(
                        self.action(
                            1,
                            if item.unread {
                                tt("inbox.action.markRead")
                            } else {
                                tt("inbox.action.markUnread")
                            }
                            .into(),
                            mark.clone(),
                            item,
                            theme,
                            cx,
                        ),
                    )
                    .child(
                        button("open", tt("common.action.open"), theme)
                            .hit_size(26.)
                            .disabled(reading)
                            .on_click(open()),
                    ),
            )
    }

    fn action(
        &self,
        index: usize,
        label: String,
        write: Write,
        item: &InboxItem,
        theme: Theme,
        cx: &Context<Self>,
    ) -> impl IntoElement + use<> {
        let key = write.lock(item);
        let busy = self.busy(&key);
        let mut action = button("action", label, theme).hit_size(26.).disabled(busy);
        let mut hint = None;
        match &write {
            Write::Stop(_) => action = action.color(theme.bad),
            Write::Resume(_) | Write::Plan(_) => action = action.primary(),
            Write::Permission(permission) => match permission.decision() {
                Decision::Deny => action = action.color(theme.bad),
                Decision::Allow => action = action.primary(),
                Decision::AllowAlways => hint = Some(permission.rule.clone()),
                _ => {}
            },
            _ => {}
        }
        let name = if matches!(write, Write::Mark(_) | Write::Stop(_)) {
            "control"
        } else {
            "reply"
        };
        row()
            .id((name, index))
            .gap(px(4.))
            .when_some(hint, |view, rule| view.tooltip(tooltip(rule)))
            .when(busy && (name == "control" || index == 0), |view| {
                view.child(spinner("saving", 12., theme.muted))
            })
            .child(action.on_click(cx.listener(move |this, _, window, cx| {
                this.write(key.clone(), write.clone(), false, window, cx);
            })))
    }

    fn description(&self, item: &InboxItem, theme: Theme, cx: &Context<Self>) -> Div {
        let line = text::line(item);
        let body = column()
            .text_size(px(12.))
            .text_color(theme.muted)
            .min_w_0();
        if item.error.is_empty() || !item.requests.is_empty() {
            return body.child(div().line_clamp(2).child(line));
        }
        let id = item.session_id.clone();
        let expanded = self.expanded.contains(&id);
        body.child(
            list_action(row().id("summary"), theme)
                .gap(px(6.))
                .child(icon(
                    if expanded { "down" } else { "right" },
                    12.,
                    theme.muted,
                ))
                .child(div().flex_1().child(line))
                .on_click(cx.listener(move |this, _, _, cx| {
                    if !this.expanded.remove(&id) {
                        this.expanded.insert(id.clone());
                    }
                    cx.notify();
                })),
        )
        .when(expanded, |body| {
            body.child(
                div()
                    .mt(px(8.))
                    .bg(theme.ground)
                    .rounded(px(6.))
                    .p(px(12.))
                    .child(item.error.clone()),
            )
        })
    }
}
