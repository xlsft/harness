use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, button, icon_button, list_action, pane, row};
use harness_wire::harness::{
    agent::v1::GetLocalTrackerIssueRequest,
    library::v1::{
        Board, GetBoardRequest, GetCardRequest, GetCardResponse, ListProjectMembersRequest,
        ProjectMember, TrackerConnectionScope,
    },
};

use super::{Issues, Resource, filters::priority};

#[derive(Default)]
pub(super) struct Detail {
    pub(super) read: Resource<GetCardResponse>,
    board: Resource<Option<Board>>,
    members: Resource<Vec<ProjectMember>>,
}

impl Issues {
    pub(super) fn select_card(&mut self, id: String, cx: &mut Context<Self>) {
        if id != self.route.card {
            self.detail = Detail::default();
            self.route.card = id.clone();
        }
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
        body = body
            .child(pane::section(tt("issues.card.relations"), theme))
            .children(card.relations.iter().enumerate().map(|(i, link)| {
                let id = link.card_id.clone();
                list_action(pane::item(("related", i), theme), theme)
                    .child(pane::caption(link.key.clone(), link.title.clone(), theme))
                    .on_click(cx.listener(move |this, _, _, cx| this.select_card(id.clone(), cx)))
            }))
            .child(pane::section(tt("issues.detail.comments"), theme))
            .children(detail.comments.iter().map(|comment| {
                div()
                    .child(pane::caption(
                        comment.author_name.clone(),
                        comment.created_at.clone(),
                        theme,
                    ))
                    .child(div().child(comment.text.clone()))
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
