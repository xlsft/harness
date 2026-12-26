use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, button, icon_button, list_action, menu_item, pane, row};
use harness_wire::harness::{
    agent::v1::GetLocalTrackerIssueRequest,
    auth::v1::GetMeRequest,
    library::v1::{
        Board, CardRelationKind, DeleteCardCommentRequest, GetBoardRequest, GetCardRequest,
        GetCardResponse, ListProjectMembersRequest, ProjectMember, RelateCardRequest,
        TrackerConnectionScope,
    },
};

use super::{Issues, Resource, actions::Effect, filters::priority};

#[derive(Default)]
pub(super) struct Detail {
    pub(super) read: Resource<GetCardResponse>,
    board: Resource<Option<Board>>,
    members: Resource<Vec<ProjectMember>>,
    caller: Resource<Option<String>>,
    confirming: Option<String>,
}

pub(super) fn can_remove_comment(configure: bool, author: &str, caller: Option<&str>) -> bool {
    configure || (!author.is_empty() && Some(author) == caller)
}

pub(super) fn relation_label(kind: CardRelationKind) -> &'static str {
    match kind {
        CardRelationKind::Blocks => tt("issues.relation.blocks"),
        CardRelationKind::BlockedBy => tt("issues.relation.blockedBy"),
        CardRelationKind::Relates => tt("issues.relation.relates"),
        CardRelationKind::Duplicates => tt("issues.relation.duplicates"),
        CardRelationKind::Unspecified => tt("issues.card.relations"),
    }
}

impl Issues {
    pub(super) fn relate(&mut self, request: RelateCardRequest, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.submit(cx, async move {
            service.relate_card(request).await?;
            Ok(Effect::Refresh)
        });
    }

    fn remove_comment(&mut self, id: &str, cx: &mut Context<Self>) {
        if self.detail.confirming.as_deref() != Some(id) {
            self.detail.confirming = Some(id.to_owned());
            cx.notify();
            return;
        }
        self.detail.confirming = None;
        let request = DeleteCardCommentRequest { id: id.to_owned() };
        let service = self.ctx.service.clone();
        self.submit(cx, async move {
            service.delete_card_comment(request).await?;
            Ok(Effect::Refresh)
        });
    }

    pub(super) fn select_card(&mut self, id: String, cx: &mut Context<Self>) {
        if id != self.route.card {
            self.detail = Detail::default();
            self.route.card = id.clone();
        }
        self.detail.confirming = None;
        let service = self.ctx.service.clone();
        self.detail.read.refresh_then(
            cx,
            |this| &mut this.detail.read,
            async move {
                let mut response = service.get_card(GetCardRequest { id: id.clone() }).await?;
                let card = response
                    .card
                    .as_ref()
                    .filter(|card| card.id == id || card.key == id)
                    .ok_or_else(|| tt("issues.card.missing").to_owned())?;
                if response.issue.is_none()
                    && let Some(link) = &card.external
                    && let Some(connection) = &link.connection
                    && connection.scope() == TrackerConnectionScope::Device
                {
                    let request = GetLocalTrackerIssueRequest {
                        connection_id: connection.id.clone(),
                        id: link.external_id.clone(),
                    };
                    match service.get_local_tracker_issue(request).await {
                        Ok(result) => response.issue = result.issue,
                        Err(error) => response.issue_error = error,
                    }
                }
                Ok(response)
            },
            |this, cx| this.load_support(cx),
        );
    }

    fn load_support(&mut self, cx: &mut Context<Self>) {
        let Some(card) = self
            .detail
            .read
            .data()
            .and_then(|result| result.card.as_ref())
        else {
            return;
        };
        let board = GetBoardRequest {
            id: card.board_id.clone(),
        };
        let members = ListProjectMembersRequest {
            id: card.project_id.clone(),
        };
        if self
            .detail
            .read
            .data()
            .is_some_and(|result| !result.comments.is_empty())
            && self.detail.caller.data().is_none()
        {
            let service = self.ctx.service.clone();
            self.detail
                .caller
                .load(cx, |this| &mut this.detail.caller, async move {
                    Ok(service
                        .get_me(GetMeRequest {})
                        .await?
                        .user
                        .map(|user| user.id))
                });
        }
        let service = self.ctx.service.clone();
        self.detail
            .board
            .load(cx, |this| &mut this.detail.board, async move {
                Ok(service.get_board(board).await?.board)
            });
        let service = self.ctx.service.clone();
        self.detail
            .members
            .load(cx, |this| &mut this.detail.members, async move {
                Ok(service.list_project_members(members).await?.members)
            });
    }

    pub(super) fn render_detail(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let frame = pane::frame(theme).child(
            pane::toolbar(theme)
                .child(
                    button("back", tt("common.action.back"), theme).on_click(cx.listener(
                        |this, _, _, cx| {
                            this.route.card.clear();
                            this.detail = Detail::default();
                            cx.notify();
                        },
                    )),
                )
                .child(
                    icon_button("reload", "refresh", tt("common.action.refresh"), theme)
                        .disabled(self.detail.read.loading())
                        .on_click(cx.listener(|this, _, _, cx| {
                            this.select_card(this.route.card.clone(), cx)
                        })),
                ),
        );
        if let Some(error) = self.detail.read.error() {
            return frame.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.select_card(this.route.card.clone(), cx)),
            ));
        }
        let Some(detail) = self.detail.read.data() else {
            return frame.child(pane::loading(theme));
        };
        let Some(card) = &detail.card else {
            return frame.child(pane::error(tt("issues.card.missing"), theme));
        };
        let board = self.detail.board.data().and_then(Option::as_ref);
        let stage = board
            .and_then(|board| board.stages.iter().find(|stage| stage.id == card.stage_id))
            .map_or("", |stage| stage.name.as_str());
        let members = self.detail.members.data();
        let assignees = card
            .assignee_ids
            .iter()
            .map(|id| {
                members
                    .and_then(|rows| rows.iter().find(|m| &m.user_id == id))
                    .map_or(id.as_str(), |member| &member.name)
            })
            .collect::<Vec<_>>()
            .join(", ");
        let meta = [
            stage,
            priority(card.priority()),
            &card.due_at,
            &assignees,
            &card.branch,
        ]
        .into_iter()
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join(" · ");
        let mut body = pane::body("issue-detail", theme)
            .child(pane::section(card.key.clone(), theme))
            .child(
                div()
                    .text_size(px(16.))
                    .text_color(theme.strong)
                    .child(card.title.clone()),
            )
            .child(div().text_color(theme.muted).child(meta))
            .child(self.actions(card, board, members.map_or(&[], Vec::as_slice), theme, cx))
            .when(!card.labels.is_empty(), |v| v.child(card.labels.join(", ")))
            .child(div().child(card.description.clone()))
            .when_some(detail.issue.as_ref(), |view, issue| {
                view.child(pane::section(issue.title.clone(), theme))
                    .child(issue.description.clone())
            })
            .when(!detail.issue_error.is_empty(), |v| {
                v.child(
                    div()
                        .text_color(theme.bad)
                        .child(detail.issue_error.clone()),
                )
            })
            .children(card.session_ids.iter().enumerate().map(|(i, id)| {
                let id = id.clone();
                button(("issue-session", i), id.clone(), theme)
                    .on_click(cx.listener(move |this, _, _, cx| this.ctx.open_session(&id, cx)))
            }));
        for (i, url) in card
            .pr_urls
            .iter()
            .chain(card.external.iter().map(|link| &link.url))
            .filter(|url| harness_links::browser_address(url))
            .enumerate()
        {
            let url = url.clone();
            body = body.child(
                list_action(pane::item(("issue-link", i), theme), theme)
                    .child(div().truncate().child(url.clone()))
                    .on_click(move |_, _, cx| cx.open_url(&url)),
            );
        }
        let editable = board.is_some_and(|board| board.can_edit && board.id == card.board_id);
        body = body
            .child(
                pane::section(tt("issues.card.relations"), theme).when(editable, |section| {
                    section.child(
                        pane::select_menu("add-relation", tt("common.action.add"), theme).items(
                            [
                                CardRelationKind::BlockedBy,
                                CardRelationKind::Blocks,
                                CardRelationKind::Relates,
                                CardRelationKind::Duplicates,
                            ]
                            .map(|kind| {
                                menu_item(relation_label(kind)).on_click(cx.listener(
                                    move |this, _, window, cx| {
                                        this.edit(super::editor::Edit::Relation(kind), window, cx)
                                    },
                                ))
                            }),
                        ),
                    )
                }),
            )
            .children(card.relations.iter().enumerate().map(|(i, link)| {
                let id = link.card_id.clone();
                row()
                    .child(
                        list_action(pane::item(("related", i), theme), theme)
                            .flex_1()
                            .min_w_0()
                            .child(relation_label(link.kind()))
                            .child(pane::caption(link.key.clone(), link.title.clone(), theme))
                            .on_click(
                                cx.listener(move |this, _, _, cx| this.select_card(id.clone(), cx)),
                            ),
                    )
                    .when(editable, |row| {
                        let request = RelateCardRequest {
                            id: card.id.clone(),
                            kind: link.kind,
                            other: link.card_id.clone(),
                            remove: true,
                        };
                        row.child(
                            button(("remove-relation", i), tt("common.action.unlink"), theme)
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    this.relate(request.clone(), cx)
                                })),
                        )
                    })
            }))
            .child(pane::section(tt("issues.detail.comments"), theme))
            .children(detail.comments.iter().enumerate().map(|(index, comment)| {
                let allowed = can_remove_comment(
                    board.is_some_and(|board| board.can_configure),
                    &comment.author_id,
                    self.detail.caller.data().and_then(Option::as_deref),
                );
                let confirming = self.detail.confirming.as_deref() == Some(&comment.id);
                let id = comment.id.clone();
                div()
                    .child(pane::caption(
                        comment.author_name.clone(),
                        comment.created_at.clone(),
                        theme,
                    ))
                    .child(div().child(comment.text.clone()))
                    .when(allowed, |body| {
                        body.child(
                            row()
                                .child(
                                    button(
                                        ("remove-comment", index),
                                        if confirming {
                                            tt("common.action.confirm")
                                        } else {
                                            tt("common.action.delete")
                                        },
                                        theme,
                                    )
                                    .on_click(cx.listener(
                                        move |this, _, _, cx| this.remove_comment(&id, cx),
                                    )),
                                )
                                .when(confirming, |row| {
                                    row.child(
                                        button(
                                            ("cancel-comment", index),
                                            tt("common.action.cancel"),
                                            theme,
                                        )
                                        .on_click(
                                            cx.listener(|this, _, _, cx| {
                                                this.detail.confirming = None;
                                                cx.notify();
                                            }),
                                        ),
                                    )
                                }),
                        )
                    })
            }))
            .child(pane::section(tt("issues.detail.history"), theme))
            .children(detail.activity.iter().map(|activity| {
                row().child(pane::caption(
                    activity.summary.clone(),
                    format!("{} · {}", activity.actor_name, activity.created_at),
                    theme,
                ))
            }));
        frame.child(body)
    }
}

#[cfg(test)]
mod tests {
    use super::can_remove_comment;

    #[test]
    fn only_board_managers_or_authenticated_authors_can_remove_a_comment() {
        assert!(can_remove_comment(true, "", None));
        assert!(can_remove_comment(false, "alice", Some("alice")));
        assert!(!can_remove_comment(false, "alice", Some("bob")));
        assert!(!can_remove_comment(false, "", Some("")));
        assert!(!can_remove_comment(false, "alice", None));
    }
}
