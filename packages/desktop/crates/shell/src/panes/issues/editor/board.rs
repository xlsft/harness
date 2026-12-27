mod bindings;
use bindings::Stage;
use std::collections::HashSet;

use gpui::{App, Context, Div, Window, prelude::*, px};
use harness_locales::tt;
use harness_ui::{button, column, row};
use harness_wire::harness::library::v1::{
    Board, BoardStage, Card, TrackerConnection, UpdateBoardRequest,
};

use super::{Edit, Editor, Field, Issues};

pub(in crate::panes::issues) struct Settings {
    request: UpdateBoardRequest,
    pub(super) name: Field,
    stages: Vec<Stage>,
    project: Field,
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
        key: &str,
        window: &mut Window,
        cx: &mut Context<Issues>,
    ) -> Self {
        let request = UpdateBoardRequest {
            id: board.id.clone(),
            name: board.name.clone(),
            stages: board.stages.clone(),
        };
        let project = Field::new(tt("issues.binding.project"), key, false, window, cx);
        let stages = request
            .stages
            .iter()
            .map(|stage| Stage::new(stage, &project, window, cx))
            .collect();
        Self {
            name: Field::new(tt("common.field.name"), &board.name, false, window, cx),
            stages,
            project,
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
            && !self.stages.is_empty()
            && self.stages.iter().all(|field| field.ready(cx))
    }

    pub(super) fn request(&self, cx: &App) -> UpdateBoardRequest {
        let mut request = self.request.clone();
        request.name = self.name.text(cx).into();
        for (stage, name) in request.stages.iter_mut().zip(&self.stages) {
            name.apply(stage, cx);
        }
        request
    }

    pub(super) fn render(&self, items: &[TrackerConnection], cx: &Context<Issues>) -> Div {
        column()
            .flex_none()
            .gap(px(10.))
            .child(self.name.render())
            .when(self.stages.iter().any(Stage::has_output), |body| {
                body.child(self.project.render())
            })
            .children(self.stages.iter().enumerate().map(|(i, name)| {
                let removable = removable(&self.request.stages, i, &self.occupied);
                column()
                    .flex_none()
                    .gap(px(6.))
                    .child(name.render(i, items, cx))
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
                                        .filter(|idx| *idx < self.stages.len());
                                    button((if delta > 0 { "later" } else { "earlier" }, i), label)
                                        .disabled(next.is_none())
                                        .on_click(cx.listener(move |this, _, _, cx| {
                                            if let (Some(Editor::Settings(form)), Some(next)) =
                                                (&mut this.editor, next)
                                                && next < form.stages.len()
                                                && i < form.stages.len()
                                            {
                                                form.request.stages.swap(i, next);
                                                form.stages.swap(i, next);
                                                cx.notify();
                                            }
                                        }))
                                }),
                            )
                            .child(
                                button(("remove-stage", i), tt("common.action.remove"))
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
                                            form.stages.remove(i);
                                            cx.notify();
                                        }
                                    })),
                            ),
                    )
            }))
            .child(
                row()
                    .gap(px(6.))
                    .child(
                        button("new-stage", tt("issues.stage.add")).on_click(cx.listener(
                            |this, _, window, cx| {
                                if let Some(Editor::Settings(form)) = &mut this.editor {
                                    form.request.stages.push(BoardStage::default());
                                    form.stages.push(Stage::new(
                                        &BoardStage::default(),
                                        &form.project,
                                        window,
                                        cx,
                                    ));
                                    cx.notify();
                                }
                            },
                        )),
                    )
                    .child(button("delete-board", tt("common.action.delete")).on_click(
                        cx.listener(|this, _, window, cx| this.edit(Edit::DeleteBoard, window, cx)),
                    )),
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
