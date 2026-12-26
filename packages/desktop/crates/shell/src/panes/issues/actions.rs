use gpui::{AnyWindowHandle, Context, Div, Window, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, button, menu_item, pane, row};
use harness_wire::harness::{
    agent::v1::{PrepareIssueSessionRequest, PrepareIssueSessionResponse},
    library::v1::{
        Board, Card, CardOutputStatus, MoveCardRequest, ProjectMember, RetryCardOutputRequest,
        SyncBoardRequest, UpdateCardRequest,
    },
};

use super::{
    Issues,
    filters::{PRIORITIES, priority},
};

pub(super) enum Effect {
    Refresh,
    Board(String),
    Views,
    Close,
    Session(PrepareIssueSessionResponse, AnyWindowHandle),
}

pub(super) fn movement(
    card: &Card,
    board: &Board,
    stage: &str,
    before: &str,
) -> Option<MoveCardRequest> {
    if !board.can_edit
        || board.id != card.board_id
        || card.id == before
        || !board.stages.iter().any(|item| item.id == stage)
    {
        return None;
    }
    Some(MoveCardRequest {
        id: card.id.clone(),
        stage_id: stage.to_owned(),
        before_card_id: before.to_owned(),
        expected_version: card.version,
        ..Default::default()
    })
}

impl Issues {
    pub(super) fn submit(
        &mut self,
        cx: &mut Context<Self>,
        task: impl Future<Output = Result<Effect, String>> + 'static,
    ) {
        if self.save.loading() {
            return;
        }
        self.save.load_then(
            cx,
            |this| &mut this.save,
            task,
            |this, cx| {
                this.editor = None;
                match this.save.take() {
                    Some(Effect::Views) => this.load_views(cx),
                    Some(Effect::Board(id)) => {
                        this.route.board = id;
                        this.board.clear();
                        this.select_project(this.route.project.clone(), cx);
                    }
                    Some(Effect::Close) => {
                        this.route.card.clear();
                        this.detail = Default::default();
                        this.select_board(this.route.board.clone(), cx);
                        this.load_list(cx);
                    }
                    Some(Effect::Session(draft, handle)) => {
                        let _ = handle.update(cx, |_, window, cx| {
                            this.ctx
                                .new_folder_draft(&draft.folder, &draft.prompt, window, cx);
                        });
                    }
                    Some(Effect::Refresh) => {
                        if !this.route.card.is_empty() {
                            this.select_card(this.route.card.clone(), cx);
                        }
                        this.select_board(this.route.board.clone(), cx);
                        this.load_list(cx);
                    }
                    None => {}
                }
            },
        );
    }

    pub(super) fn sync_board(&mut self, cx: &mut Context<Self>) {
        let Some(board) = self
            .board
            .data()
            .and_then(|data| data.board.as_ref())
            .filter(|board| board.can_configure)
        else {
            return;
        };
        let request = SyncBoardRequest {
            id: board.id.clone(),
        };
        let service = self.ctx.service.clone();
        self.submit(cx, async move {
            service.sync_board(request).await?;
            Ok(Effect::Refresh)
        });
    }

    pub(super) fn drop_card(
        &mut self,
        card: &Card,
        stage: &str,
        before: &str,
        cx: &mut Context<Self>,
    ) {
        let Some(data) = self.board.data() else {
            return;
        };
        if !data
            .cards
            .iter()
            .any(|row| row.id == card.id && row.version == card.version)
        {
            return;
        }
        let Some(request) = data
            .board
            .as_ref()
            .and_then(|board| movement(card, board, stage, before))
        else {
            return;
        };
        self.move_card(request, cx);
    }

    fn move_card(&mut self, request: MoveCardRequest, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.submit(cx, async move {
            service.move_card(request).await?;
            Ok(Effect::Refresh)
        });
    }

    pub(super) fn patch(&mut self, patch: UpdateCardRequest, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.submit(cx, async move {
            service.update_card(patch).await?;
            Ok(Effect::Refresh)
        });
    }

    fn start(&mut self, card_id: String, window: &Window, cx: &mut Context<Self>) {
        let handle = window.window_handle();
        let service = self.ctx.service.clone();
        self.submit(cx, async move {
            let draft = service
                .prepare_issue_session(PrepareIssueSessionRequest { card_id })
                .await?;
            Ok(Effect::Session(draft, handle))
        });
    }

    pub(super) fn actions(
        &self,
        card: &Card,
        board: Option<&Board>,
        members: &[ProjectMember],
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let id = card.id.clone();
        let bar = row().flex_none().flex_wrap().gap(px(8.)).child(
            button("start-issue", tt("issues.card.start"), theme).on_click(
                cx.listener(move |this, _, window, cx| this.start(id.clone(), window, cx)),
            ),
        );
        let Some(board) = board.filter(|board| board.can_edit && board.id == card.board_id) else {
            return bar;
        };
        let stage = board
            .stages
            .iter()
            .find(|stage| stage.id == card.stage_id)
            .map_or(tt("issues.card.stage"), |stage| &stage.name);
        let stages = pane::select_menu("stage", stage.to_owned(), theme).items(
            board.stages.iter().filter_map(|stage| {
                let request = movement(card, board, &stage.id, "")?;
                Some(
                    menu_item(stage.name.clone())
                        .selected(card.stage_id == stage.id)
                        .disabled(card.stage_id == stage.id)
                        .on_click(
                            cx.listener(move |this, _, _, cx| this.move_card(request.clone(), cx)),
                        ),
                )
            }),
        );
        let priorities = pane::select_menu("priority", tt("issues.card.priority"), theme).items(
            PRIORITIES.map(|value| {
                let patch = UpdateCardRequest {
                    id: card.id.clone(),
                    priority: Some(value as i32),
                    ..Default::default()
                };
                menu_item(priority(value))
                    .selected(card.priority() == value)
                    .disabled(card.priority() == value)
                    .on_click(cx.listener(move |this, _, _, cx| this.patch(patch.clone(), cx)))
            }),
        );
        let assignees = pane::select_menu("assignees", tt("issues.card.assignees"), theme).items(
            members.iter().map(|member| {
                let mut ids = card.assignee_ids.clone();
                let selected = ids.contains(&member.user_id);
                if selected {
                    ids.retain(|id| id != &member.user_id);
                } else {
                    ids.push(member.user_id.clone());
                }
                let patch = UpdateCardRequest {
                    id: card.id.clone(),
                    set_assignees: true,
                    assignee_ids: ids,
                    ..Default::default()
                };
                menu_item(member.name.clone())
                    .description(member.email.clone())
                    .selected(selected)
                    .on_click(cx.listener(move |this, _, _, cx| this.patch(patch.clone(), cx)))
            }),
        );
        bar.child(stages)
            .child(
                button("edit-issue", tt("common.action.edit"), theme).on_click(cx.listener(
                    |this, _, window, cx| this.edit(super::editor::Edit::Card, window, cx),
                )),
            )
            .child(
                button("add-comment", tt("issues.card.comment"), theme).on_click(cx.listener(
                    |this, _, window, cx| this.edit(super::editor::Edit::Comment, window, cx),
                )),
            )
            .child(
                button("delete-issue", tt("common.action.delete"), theme).on_click(cx.listener(
                    |this, _, window, cx| this.edit(super::editor::Edit::Delete, window, cx),
                )),
            )
            .child(priorities)
            .when(!members.is_empty(), |bar| bar.child(assignees))
            .when(
                card.output
                    .as_ref()
                    .is_some_and(|output| output.status() == CardOutputStatus::Failed),
                |bar| {
                    let card_id = card.id.clone();
                    bar.child(
                        button("retry-output", tt("common.action.retry"), theme).on_click(
                            cx.listener(move |this, _, _, cx| {
                                let service = this.ctx.service.clone();
                                let request = RetryCardOutputRequest {
                                    card_id: card_id.clone(),
                                };
                                this.submit(cx, async move {
                                    service.retry_card_output(request).await?;
                                    Ok(Effect::Refresh)
                                });
                            }),
                        ),
                    )
                },
            )
    }
}
