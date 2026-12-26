use std::collections::HashSet;

use gpui::{App, Context, Div, Window, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, button, column, row};
use harness_wire::harness::library::v1::{Board, BoardStage, Card, UpdateBoardRequest};

use super::{Edit, Editor, Field, Issues};

pub(in crate::panes::issues) struct Settings {
    request: UpdateBoardRequest,
    pub(super) name: Field,
    names: Vec<Field>,
    occupied: HashSet<String>,
}

fn removable(stages: &[BoardStage], index: usize, occupied: &HashSet<String>) -> bool {
    stages.len() > 1
        && stages
            .get(index)
            .is_some_and(|stage| stage.id.is_empty() || !occupied.contains(&stage.id))
}

impl Settings {
    pub(super) fn new(
        board: &Board,
        cards: &[Card],
        window: &mut Window,
        cx: &mut Context<Issues>,
    ) -> Self {
        let request = UpdateBoardRequest {
            id: board.id.clone(),
            name: board.name.clone(),
            stages: board.stages.clone(),
        };
        let names = request
            .stages
            .iter()
            .map(|stage| Field::new(tt("issues.card.stage"), &stage.name, false, window, cx))
            .collect();
        Self {
            name: Field::new(tt("common.field.name"), &board.name, false, window, cx),
            names,
            request,
            occupied: cards
                .iter()
                .filter(|card| card.board_id == board.id)
                .map(|card| card.stage_id.clone())
                .collect(),
        }
    }

    pub(super) fn ready(&self, cx: &App) -> bool {
        self.name.ready(cx)
            && !self.names.is_empty()
            && self.names.iter().all(|field| field.ready(cx))
    }

    pub(super) fn request(&self, cx: &App) -> UpdateBoardRequest {
        let mut request = self.request.clone();
        request.name = self.name.text(cx).into();
        for (stage, name) in request.stages.iter_mut().zip(&self.names) {
            stage.name = name.text(cx).into();
        }
        request
    }

    pub(super) fn render(&self, theme: Theme, cx: &Context<Issues>) -> Div {
        column()
            .flex_none()
            .gap(px(10.))
            .child(self.name.render(theme))
            .children(self.names.iter().enumerate().map(|(i, name)| {
                let removable = removable(&self.request.stages, i, &self.occupied);
                column()
                    .flex_none()
                    .gap(px(6.))
                    .child(name.render(theme))
                    .child(
                        row()
                            .gap(px(6.))
                            .children(
                                [
                                    (-1isize, tt("issues.stage.earlier")),
                                    (1, tt("issues.stage.later")),
                                ]
                                .map(|(delta, label)| {
                                    let next = i
                                        .checked_add_signed(delta)
                                        .filter(|idx| *idx < self.names.len());
                                    button(
                                        (if delta > 0 { "later" } else { "earlier" }, i),
                                        label,
                                        theme,
                                    )
                                    .disabled(next.is_none())
                                    .on_click(cx.listener(
                                        move |this, _, _, cx| {
                                            if let (Some(Editor::Settings(form)), Some(next)) =
                                                (&mut this.editor, next)
                                                && next < form.names.len()
                                                && i < form.names.len()
                                            {
                                                form.request.stages.swap(i, next);
                                                form.names.swap(i, next);
                                                cx.notify();
                                            }
                                        },
                                    ))
                                }),
                            )
                            .child(
                                button(("remove-stage", i), tt("common.action.remove"), theme)
                                    .disabled(!removable)
                                    .on_click(cx.listener(move |this, _, _, cx| {
                                        if let Some(Editor::Settings(form)) = &mut this.editor
                                            && self::removable(
                                                &form.request.stages,
                                                i,
                                                &form.occupied,
                                            )
                                        {
                                            form.request.stages.remove(i);
                                            form.names.remove(i);
                                            cx.notify();
                                        }
                                    })),
                            ),
                    )
            }))
            .child(
                row()
                    .gap(px(6.))
                    .child(button("new-stage", tt("issues.stage.add"), theme).on_click(
                        cx.listener(|this, _, window, cx| {
                            if let Some(Editor::Settings(form)) = &mut this.editor {
                                form.request.stages.push(BoardStage::default());
                                form.names.push(Field::new(
                                    tt("issues.card.stage"),
                                    "",
                                    false,
                                    window,
                                    cx,
                                ));
                                cx.notify();
                            }
                        }),
                    ))
                    .child(
                        button("delete-board", tt("common.action.delete"), theme).on_click(
                            cx.listener(|this, _, window, cx| {
                                this.edit(Edit::DeleteBoard, window, cx)
                            }),
                        ),
                    ),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn last_and_occupied_stages_cannot_be_removed() {
        let stages = [
            BoardStage {
                id: "inbox".into(),
                ..Default::default()
            },
            BoardStage::default(),
        ];
        let occupied = HashSet::from(["inbox".to_owned()]);
        assert!(!removable(&stages, 0, &occupied));
        assert!(removable(&stages, 1, &occupied));
        assert!(!removable(&stages[1..], 0, &occupied));
    }
}
