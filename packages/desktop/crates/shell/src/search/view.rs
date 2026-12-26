use gpui::{AnyElement, Context, Focusable, Render, Window, div, prelude::*, px};
use harness_input::{Direction, Key};
use harness_locales::tt;
use harness_ui::{
    LoaderSize, Theme, column, group_action, icon, icon_button, keycap, list_row, loading_mark,
    modal, pane, row, tooltip,
};

use super::{Scope, Search, results::Line};

impl Search {
    fn key(&mut self, key: &Key, window: &mut Window, cx: &mut Context<Self>) {
        let input = self.input.read(cx);
        if input.composing() || !input.focus_handle(cx).is_focused(window) {
            return;
        }
        match key {
            Key::Move(
                direction @ (Direction::Left
                | Direction::Right
                | Direction::WordLeft
                | Direction::WordRight),
                false,
            ) if input.value().is_empty() || window.modifiers().alt => {
                let (scope, _) = self.query(cx);
                let n = Scope::TABS.len();
                let delta = if matches!(direction, Direction::Right | Direction::WordRight) {
                    1
                } else {
                    n - 1
                };
                self.choose(Scope::TABS[(scope as usize + delta) % n], window, cx);
            }
            Key::Move(Direction::Up | Direction::Down, false) | Key::Submit => {
                let results = self.results(cx);
                if matches!(key, Key::Submit) {
                    if let Some(index) = results.active(self.selected.as_ref()) {
                        self.activate(results.0[index].target().cloned(), window, cx);
                    }
                } else if let Some(index) = results.step(
                    self.selected.as_ref(),
                    matches!(key, Key::Move(Direction::Down, false)),
                ) {
                    self.selected = results.0[index].target().cloned();
                    self.scroll.scroll_to_item(index);
                    cx.notify();
                }
            }
            _ => return,
        }
        cx.stop_propagation();
    }

    fn line(&self, line: Line, index: usize, active: bool, cx: &Context<Self>) -> AnyElement {
        let theme = Theme::current();

        match line {
            Line::Heading(label) => pane::section(label)
                .px(px(20.))
                .pt(px(if index == 0 { 16. } else { 8. }))
                .pb(px(4.))
                .text_size(px(11.5))
                .into_any_element(),
            Line::Empty(label) => div()
                .flex_none()
                .px(px(20.))
                .py(px(8.))
                .text_color(theme.muted)
                .child(label)
                .into_any_element(),
            Line::Loading => row()
                .flex_none()
                .gap(px(8.))
                .px(px(20.))
                .py(px(8.))
                .text_color(theme.muted)
                .child(loading_mark(("loading", index), LoaderSize::Inline))
                .child(tt("common.status.loading"))
                .into_any_element(),
            Line::Item {
                target,
                glyph,
                label,
                hint,
            } => {
                let hover = target.clone();
                let detail = if hint.is_empty() {
                    label.clone()
                } else {
                    format!("{label}\n{hint}")
                };
                group_action(list_row(("search-result", index)))
                    .mx(px(8.))
                    .h(px(36.))
                    .gap(px(12.))
                    .px(px(12.))
                    .text_size(px(13.))
                    .when(active, |item| {
                        item.bg(theme.raised).text_color(theme.strong)
                    })
                    .tooltip(tooltip(detail))
                    .child(icon(glyph, 14., theme.muted))
                    .child(div().min_w_0().truncate().child(label))
                    .child(
                        div()
                            .min_w_0()
                            .flex_1()
                            .truncate()
                            .text_size(px(11.5))
                            .text_color(theme.muted)
                            .child(hint),
                    )
                    .when(active, |item| item.child(icon("enter", 13., theme.muted)))
                    .on_mouse_move(cx.listener(move |this, _, _, cx| {
                        if this.selected.as_ref() != Some(&hover) {
                            this.selected = Some(hover.clone());
                            cx.notify();
                        }
                    }))
                    .on_click(cx.listener(move |this, _, window, cx| {
                        if this
                            .results(cx)
                            .0
                            .iter()
                            .any(|line| line.target() == Some(&target))
                        {
                            this.activate(Some(target.clone()), window, cx);
                        }
                    }))
                    .into_any_element()
            }
        }
    }
}

impl Render for Search {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        let (scope, _) = self.query(cx);
        let results = self.results(cx);
        let active = results.active(self.selected.as_ref());
        let header = column()
            .flex_none()
            .capture_action(cx.listener(Self::key))
            .child(
                row()
                    .px(px(20.))
                    .pt(px(16.))
                    .gap(px(8.))
                    .child(icon("search", 15., theme.muted))
                    .child(div().min_w_0().flex_1().child(self.input.clone()))
                    .child(
                        icon_button("dismiss-search", "close", tt("search.shortcut.close"))
                            .on_click(
                                cx.listener(|this, _, window, cx| this.activate(None, window, cx)),
                            ),
                    ),
            )
            .child(
                pane::filter_tabs()
                    .border_b_1()
                    .border_color(theme.line)
                    .px(px(16.))
                    .py(px(12.))
                    .children(Scope::TABS.map(|tab| {
                        pane::filter_tab(("search-scope", tab as usize), tab.label(), tab == scope)
                            .on_click(
                                cx.listener(move |this, _, window, cx| {
                                    this.choose(tab, window, cx)
                                }),
                            )
                    })),
            );
        let footer = row()
            .w_full()
            .px(px(8.))
            .flex_wrap()
            .gap(px(16.))
            .text_size(px(11.5))
            .text_color(theme.muted)
            .child(
                row()
                    .gap(px(6.))
                    .child(tt("search.shortcut.close"))
                    .child(keycap("esc")),
            )
            .child(
                row()
                    .gap(px(6.))
                    .child(tt("search.shortcut.scope"))
                    .child(keycap("←"))
                    .child(keycap("→")),
            )
            .child(
                row()
                    .gap(px(6.))
                    .child(tt("common.action.open"))
                    .child(keycap("↵")),
            );
        modal("global-search", tt("common.action.search"))
            .width(640.)
            .top()
            .initial_focus(self.input.read(cx).focus_handle(cx))
            .header(header)
            .track_scroll(&self.scroll)
            .children(
                results
                    .0
                    .into_iter()
                    .enumerate()
                    .map(|(i, line)| self.line(line, i, Some(i) == active, cx)),
            )
            .footer(footer)
            .on_dismiss(cx.listener(|this, _, window, cx| this.activate(None, window, cx)))
    }
}
