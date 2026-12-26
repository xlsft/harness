use gpui::{Context, Div, FontWeight, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{LoaderSize, Theme, button, column, loading_mark, mono, pane, row};

use super::{Attempt, AttemptGroup, Comparison, Pane, can_discard, can_keep, shown, status};

impl Render for Comparison {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        let mut page = pane::frame()
            .p(px(24.))
            .gap(px(16.))
            .text_size(px(12.))
            .text_color(theme.muted)
            .child(
                row()
                    .gap_3()
                    .child(
                        column()
                            .flex_1()
                            .min_w_0()
                            .child(
                                div()
                                    .text_size(px(18.))
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_color(theme.strong)
                                    .child(tt("attempts.title")),
                            )
                            .when_some(self.group.as_ref(), |header, g| {
                                header.child(div().truncate().child(g.prompt.clone()))
                            }),
                    )
                    .child(
                        button("attempts-back", tt("common.action.back"))
                            .on_click(cx.listener(Self::close)),
                    ),
            );
        let error = self.error.as_deref().or_else(|| self.mutation.error());
        if let Some(error) = error {
            page = page.child(pane::retry(
                error.to_owned(),
                cx.listener(|this, _, window, cx| this.watch(window, cx)),
            ));
        }
        if let Some(group) = self.group.as_ref() {
            page.child(
                row()
                    .id("attempts")
                    .flex_1()
                    .min_h_0()
                    .w_full()
                    .gap_2()
                    .overflow_x_scroll()
                    .children(shown(group).map(|a| self.attempt(a, cx).into_any_element())),
            )
            .child(self.footer(group, cx))
        } else if self.ctx.section.as_deref().is_none_or(str::is_empty) {
            page.child(tt("attempts.empty"))
        } else {
            page.when(error.is_none(), |p| {
                p.child(
                    row()
                        .gap_2()
                        .child(loading_mark("loading-attempts", LoaderSize::Inline))
                        .child(tt("attempts.loading")),
                )
            })
        }
    }
}

impl Comparison {
    fn close(&mut self, _: &gpui::ClickEvent, _: &mut Window, cx: &mut Context<Self>) {
        self.ctx.close_pane(Pane::Attempts, cx.entity_id(), cx);
    }

    fn attempt(&self, a: &Attempt, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        let index = a.index;
        let key = index as usize;
        let mut header = column()
            .flex_none()
            .gap_1()
            .border_b_1()
            .border_color(theme.line)
            .px_3()
            .py_2()
            .child(
                row()
                    .gap_2()
                    .child(
                        div()
                            .text_color(theme.strong)
                            .child(format_tt("attempts.number", &[&index.saturating_add(1)])),
                    )
                    .when(a.kept, |r| {
                        r.child(div().text_color(theme.accent).child(tt("attempts.kept")))
                    })
                    .child(div().flex_1())
                    .child(status::state(a)),
            )
            .when(!a.branch.is_empty(), |h| {
                h.child(
                    div()
                        .font_family(mono(cx))
                        .text_size(px(11.5))
                        .truncate()
                        .child(a.branch.clone()),
                )
            });
        if let Some(check) = a.check.as_ref() {
            let (text, color) = status::check(check);
            let expanded = self.expanded.contains(&index);
            header = header
                .child(
                    row().child(
                        button(("attempt-check", key), text)
                            .size(11.5)
                            .hit_size(21.)
                            .color(color)
                            .selected(expanded)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                if !this.expanded.remove(&index) {
                                    this.expanded.insert(index);
                                }
                                cx.notify();
                            })),
                    ),
                )
                .when(expanded, |h| {
                    h.child(
                        div()
                            .id(("check-output", key))
                            .max_h(px(160.))
                            .overflow_y_scroll()
                            .font_family(mono(cx))
                            .text_size(px(11.))
                            .text_color(theme.text)
                            .child(check.output.clone()),
                    )
                });
        }
        let id = a.session_id.clone();
        header = header.child(
            row()
                .gap_2()
                .when(!id.is_empty(), |r| {
                    r.child(
                        button(("open-attempt", key), tt("common.action.open")).on_click(
                            cx.listener(move |this, _, _, cx| this.ctx.open_session(&id, cx)),
                        ),
                    )
                })
                .when(can_keep(a), |r| {
                    r.child(
                        button(("keep-attempt", key), tt("attempts.keep"))
                            .disabled(self.mutation.loading() || self.error.is_some())
                            .on_click(
                                cx.listener(move |this, _, _, cx| this.mutate(Some(index), cx)),
                            ),
                    )
                }),
        );
        let mut card = column()
            .id(("attempt", key))
            .flex_1()
            .min_w(px(320.))
            .h_full()
            .min_h_0()
            .border_1()
            .border_color(if a.kept { theme.accent } else { theme.line })
            .child(header);
        card = if let Some(diff) = self.diffs.get(&a.session_id) {
            card.child(div().flex_1().min_h_0().child(diff.clone()))
        } else {
            card.child(div().px_3().py_2().child(tt("attempts.noChanges")))
        };
        card
    }

    fn footer(&self, group: &AttemptGroup, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let mut bar = row()
            .gap_2()
            .flex_none()
            .border_t_1()
            .border_color(theme.line)
            .pt_4();
        let mut warning = div().flex_1().truncate().text_color(theme.bad);
        let others = shown(group).filter(|a| !a.kept);
        let count = others.clone().count();
        if self.confirm {
            let branches = others
                .map(|a| a.branch.as_str())
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(", ");
            warning = warning.child(format_tt("attempts.discard.warning", &[&count, &branches]));
        }
        bar = bar.child(warning);
        if group.kept_index >= 0 && count > 0 {
            let (label, color) = if self.confirm {
                (tt("attempts.discard.confirm"), theme.bad)
            } else {
                (tt("attempts.discard.others"), theme.muted)
            };
            bar = bar.child(
                button("discard-attempts", label)
                    .color(color)
                    .disabled(
                        !can_discard(group) || self.mutation.loading() || self.error.is_some(),
                    )
                    .on_click(cx.listener(|this, _, _, cx| this.mutate(None, cx))),
            );
        }
        bar.child(button("attempts-close", tt("attempts.close")).on_click(cx.listener(Self::close)))
    }
}
