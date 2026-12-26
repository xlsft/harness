use gpui::{Context, Div, SharedString, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, list_action, menu_item, pane, row, tooltip};
use harness_wire::harness::library::v1::{Board, BoardScope, Card, CardOutputStatus, ProjectLevel};

use super::{Issues, editor::Edit, filters::priority};

struct Drag(SharedString);

impl Render for Drag {
    fn render(&mut self, window: &mut gpui::Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .bg(Theme::from_appearance(window.appearance()).surface)
            .p_2()
            .child(self.0.clone())
    }
}

fn board_name(board: &Board) -> String {
    if board.scope() == BoardScope::Personal {
        return format_tt("issues.board.personal", &[&board.name]);
    }
    board.name.clone()
}

impl Issues {
    pub(super) fn render_board(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let label = self
            .board_rows()
            .iter()
            .find(|board| board.id == self.route.board)
            .map(board_name)
            .unwrap_or_else(|| tt("issues.board.title").into());
        let menu = pane::select_menu("issue-board", label, theme)
            .disabled(self.board_rows().is_empty())
            .items(self.board_rows().iter().map(|board| {
                let id = board.id.clone();
                menu_item(board_name(board))
                    .selected(self.route.board == id)
                    .on_click(cx.listener(move |this, _, _, cx| this.select_board(id.clone(), cx)))
            }));
        let frame = pane::frame(theme).child(
            pane::toolbar(theme)
                .child(menu)
                .child(
                    pane::select_menu("new-board", tt("issues.board.create"), theme).items(
                        [BoardScope::Personal, BoardScope::Shared]
                            .into_iter()
                            .filter(|scope| {
                                *scope == BoardScope::Personal
                                    || self
                                        .current_project()
                                        .is_some_and(|p| p.level() == ProjectLevel::Manage)
                            })
                            .map(|scope| {
                                menu_item(if scope == BoardScope::Personal {
                                    tt("issues.board.private")
                                } else {
                                    tt("issues.board.shared")
                                })
                                .on_click(cx.listener(
                                    move |this, _, window, cx| {
                                        this.edit(Edit::Board(scope), window, cx)
                                    },
                                ))
                            }),
                    ),
                )
                .when(
                    self.board
                        .data()
                        .and_then(|data| data.board.as_ref())
                        .is_some_and(|board| board.can_configure),
                    |bar| {
                        bar.child(
                            button("board-settings", tt("issues.board.settings"), theme).on_click(
                                cx.listener(|this, _, window, cx| {
                                    this.edit(Edit::Settings, window, cx)
                                }),
                            ),
                        )
                        .child(
                            button("sync", tt("issues.board.sync"), theme)
                                .on_click(cx.listener(|this, _, _, cx| this.sync_board(cx))),
                        )
                    },
                ),
        );
        let Some(response) = self.board.data() else {
            return if self.loading() {
                frame.child(pane::loading(theme))
            } else {
                frame.child(pane::empty("tasks", tt("issues.board.empty"), "", theme))
            };
        };
        let Some(board) = &response.board else {
            return frame.child(pane::empty("tasks", tt("issues.board.empty"), "", theme));
        };
        frame.child(
            row()
                .id("issue-columns")
                .items_start()
                .flex_1()
                .min_h_0()
                .overflow_x_scroll()
                .children(board.stages.iter().enumerate().map(|(index, stage)| {
                    let cards = response
                        .cards
                        .iter()
                        .filter(|card| card.stage_id == stage.id);
                    column().w(px(280.)).flex_none().h_full().min_h_0().child(
                        pane::body(SharedString::from(stage.id.clone()), theme)
                            .when(board.can_edit, |view| {
                                let id = stage.id.clone();
                                view.on_drop(cx.listener(move |this, card: &Card, _, cx| {
                                    this.drop_card(card, &id, "", cx)
                                }))
                            })
                            .child(
                                pane::section(stage.name.clone(), theme)
                                    .child(cards.clone().count().to_string())
                                    .when(board.can_edit, |section| {
                                        let id = stage.id.clone();
                                        section.child(
                                            button(
                                                ("add-issue", index),
                                                tt("issues.card.create"),
                                                theme,
                                            )
                                            .on_click(
                                                cx.listener(move |this, _, window, cx| {
                                                    this.edit(Edit::New(id.clone()), window, cx)
                                                }),
                                            ),
                                        )
                                    }),
                            )
                            .children(stage.inputs.iter().map(|source| {
                                if source.last_error.is_empty() {
                                    div()
                                        .text_color(theme.muted)
                                        .child(format_tt("issues.board.source", &[&source.query]))
                                } else {
                                    div().text_color(theme.bad).child(format_tt(
                                        "issues.board.sourceError",
                                        &[&source.last_error],
                                    ))
                                }
                            }))
                            .children(cards.map(|card| self.card_row(card, theme, cx))),
                    )
                })),
        )
    }

    pub(super) fn card_row(
        &self,
        card: &Card,
        theme: Theme,
        cx: &Context<Self>,
    ) -> impl IntoElement + use<> {
        let id = card.id.clone();
        let mut tags = vec![card.key.clone(), priority(card.priority()).to_owned()];
        tags.extend(card.labels.iter().cloned());
        if card.comment_count > 0 {
            tags.push(format_tt("issues.card.comments", &[&card.comment_count]));
        }
        if !card.due_at.is_empty() {
            tags.push(card.due_at.clone());
        }
        let caption = tags
            .into_iter()
            .filter(|value| !value.is_empty())
            .collect::<Vec<_>>()
            .join(" · ");
        list_action(column().id(SharedString::from(id.clone())), theme)
            .flex_none()
            .min_w_0()
            .gap(px(4.))
            .rounded(px(8.))
            .p(px(10.))
            .bg(theme.surface)
            .tooltip(tooltip(card.title.clone()))
            .when(
                !self.filters.active
                    && self
                        .board
                        .data()
                        .and_then(|data| data.board.as_ref())
                        .is_some_and(|board| board.can_edit),
                |view| {
                    let stage = card.stage_id.clone();
                    let before = card.id.clone();
                    view.on_drag(card.clone(), |card, _, _, cx| {
                        cx.new(|_| Drag(card.key.clone().into()))
                    })
                    .on_drop(cx.listener(move |this, card: &Card, _, cx| {
                        cx.stop_propagation();
                        this.drop_card(card, &stage, &before, cx);
                    }))
                },
            )
            .child(
                div()
                    .text_color(theme.strong)
                    .line_clamp(3)
                    .child(card.title.clone()),
            )
            .child(
                div()
                    .text_color(theme.muted)
                    .text_size(px(11.))
                    .line_clamp(2)
                    .child(caption),
            )
            .when(
                card.output
                    .as_ref()
                    .is_some_and(|output| output.status() == CardOutputStatus::Failed),
                |view| {
                    view.child(
                        div()
                            .text_color(theme.bad)
                            .child(tt("issues.output.failed")),
                    )
                },
            )
            .on_click(cx.listener(move |this, _, _, cx| this.select_card(id.clone(), cx)))
    }
}
