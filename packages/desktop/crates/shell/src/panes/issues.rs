//! The issue workspace owns project and board navigation, list filters and the selected card.

mod actions;
mod board;
mod detail;
mod editor;
mod filters;
#[cfg(test)]
mod tests;
mod trackers;
mod views;

use gpui::{AnyView, App, Context, Div, Render, Window, div, prelude::*};
use harness_locales::tt;
use harness_ui::{Theme, icon_button, menu_item, pane, spinner};
use harness_wire::harness::library::v1::{
    Board, EnsureDefaultProjectRequest, GetBoardRequest, GetBoardResponse, ListBoardsRequest,
    ListBoardsResponse, ListProjectsRequest, Project, TrackerConnection,
};

use super::{PaneContext, resource::Resource};
use detail::Detail;
use filters::Filters;

#[derive(Default)]
struct Route {
    project: String,
    board: String,
    card: String,
}

impl Route {
    fn parse(section: Option<&str>) -> Self {
        match section
            .unwrap_or_default()
            .split('/')
            .collect::<Vec<_>>()
            .as_slice()
        {
            ["project", project, "board", board] => Self {
                project: project.to_string(),
                board: board.to_string(),
                ..Self::default()
            },
            ["project", project] => Self {
                project: project.to_string(),
                ..Self::default()
            },
            ["card", card] | [card] => Self {
                card: card.to_string(),
                ..Self::default()
            },
            _ => Self::default(),
        }
    }
}

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    if ctx.section.as_deref() == Some("trackers") {
        return trackers::open(ctx, window, cx);
    }
    cx.new(|cx| {
        let mut issues = Issues {
            route: Route::parse(ctx.section.as_deref()),
            ctx,
            projects: Resource::default(),
            boards: Resource::default(),
            board: Resource::default(),
            filters: Filters::new(window, cx),
            detail: Detail::default(),
            save: Resource::default(),
            editor: None,
            connections: Resource::default(),
            views: views::Views::new(window, cx),
        };
        issues.refresh(cx);
        issues
    })
    .into()
}

struct Issues {
    ctx: PaneContext,
    route: Route,
    projects: Resource<Vec<Project>>,
    boards: Resource<ListBoardsResponse>,
    board: Resource<GetBoardResponse>,
    filters: Filters,
    detail: Detail,
    save: Resource<actions::Effect>,
    editor: Option<editor::Editor>,
    connections: Resource<Vec<TrackerConnection>>,
    views: views::Views,
}

impl Issues {
    fn refresh(&mut self, cx: &mut Context<Self>) {
        self.load_views(cx);
        if !self.route.card.is_empty() {
            self.select_card(self.route.card.clone(), cx);
        }
        let service = self.ctx.service.clone();
        self.projects.refresh_then(
            cx,
            |this| &mut this.projects,
            async move {
                let mut projects = service
                    .list_projects(ListProjectsRequest {})
                    .await?
                    .projects;
                if projects.is_empty() {
                    projects.extend(
                        service
                            .ensure_default_project(EnsureDefaultProjectRequest {})
                            .await?
                            .project,
                    );
                }
                Ok(projects)
            },
            |this, cx| {
                let projects = this.project_rows();
                let selected = projects
                    .iter()
                    .find(|p| p.id == this.route.project)
                    .or_else(|| projects.first());
                this.select_project(selected.map(|p| p.id.clone()).unwrap_or_default(), cx);
            },
        );
    }

    fn project_rows(&self) -> &[Project] {
        self.projects.data().map_or(&[], Vec::as_slice)
    }

    fn current_project(&self) -> Option<&Project> {
        self.project_rows()
            .iter()
            .find(|p| p.id == self.route.project)
    }

    fn board_rows(&self) -> &[Board] {
        self.boards.data().map_or(&[], |data| &data.boards)
    }

    fn select_project(&mut self, id: String, cx: &mut Context<Self>) {
        if id != self.route.project {
            self.route.project = id;
            self.route.board.clear();
            self.board.clear();
            self.boards.clear();
            self.filters.cards.clear();
        }
        if self.route.project.is_empty() {
            return;
        }
        let service = self.ctx.service.clone();
        let project_id = self.route.project.clone();
        self.boards.refresh_then(
            cx,
            |this| &mut this.boards,
            async move { service.list_boards(ListBoardsRequest { project_id }).await },
            |this, cx| {
                let boards = this.board_rows();
                let selected = boards
                    .iter()
                    .find(|b| b.id == this.route.board)
                    .or_else(|| boards.first());
                this.select_board(selected.map(|b| b.id.clone()).unwrap_or_default(), cx);
            },
        );
        self.load_list(cx);
    }

    fn select_board(&mut self, id: String, cx: &mut Context<Self>) {
        if self.route.board != id {
            self.board.clear();
            self.route.board = id;
        }
        if self.route.board.is_empty() {
            return;
        }
        let service = self.ctx.service.clone();
        let id = self.route.board.clone();
        self.board.refresh(cx, |this| &mut this.board, async move {
            service.get_board(GetBoardRequest { id }).await
        });
    }

    fn toolbar(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let project = self
            .current_project()
            .map(project_name)
            .unwrap_or_else(|| tt("common.scope.project").into());
        let projects = pane::select_menu("issue-project", project, theme)
            .disabled(self.project_rows().is_empty())
            .items(self.project_rows().iter().map(|project| {
                let id = project.id.clone();
                menu_item(project_name(project))
                    .selected(self.route.project == id)
                    .on_click(
                        cx.listener(move |this, _, _, cx| this.select_project(id.clone(), cx)),
                    )
            }));
        pane::toolbar(theme)
            .children(
                [
                    (false, tt("issues.board.title")),
                    (true, tt("issues.list.title")),
                ]
                .map(|(list, title)| {
                    pane::tab(
                        ("issue-mode", usize::from(list)),
                        title,
                        self.filters.active == list,
                        theme,
                    )
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.filters.active = list;
                        this.load_list(cx);
                        cx.notify();
                    }))
                }),
            )
            .child(div().flex_1().min_w_0().child(projects))
            .when(self.loading(), |bar| {
                bar.child(spinner("issues-loading", 14., theme.muted))
            })
            .child(
                icon_button(
                    "issues-refresh",
                    "refresh",
                    tt("common.action.refresh"),
                    theme,
                )
                .disabled(self.loading())
                .on_click(cx.listener(|this, _, _, cx| this.refresh(cx))),
            )
    }

    fn loading(&self) -> bool {
        self.projects.loading()
            || self.boards.loading()
            || self.board.loading()
            || self.filters.cards.loading()
            || self.detail.read.loading()
    }
}

fn project_name(project: &Project) -> String {
    let Some(metadata) = &project.metadata else {
        return project.id.clone();
    };
    if metadata.ticker.is_empty() {
        return metadata.name.clone();
    }
    format!("{} · {}", metadata.ticker, metadata.name)
}

impl Render for Issues {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        if self.save.loading() {
            return pane::frame(theme).child(pane::loading(theme));
        }
        if let Some(error) = self.save.error() {
            return pane::frame(theme).child(pane::error(error.to_owned(), theme).child(
                harness_ui::button("return", tt("common.action.back"), theme).on_click(
                    cx.listener(|this, _, _, cx| {
                        this.save.clear();
                        this.refresh(cx);
                    }),
                ),
            ));
        }
        if let Some(editor) = &self.editor {
            return editor.render(&self.connections, theme, cx);
        }
        if !self.route.card.is_empty() {
            return self.render_detail(theme, cx);
        }
        let frame = pane::frame(theme).child(self.toolbar(theme, cx));
        let error = self
            .projects
            .error()
            .or(self.boards.error())
            .or(if self.filters.active {
                self.filters.cards.error().or(self.views.list.error())
            } else {
                self.board.error()
            });
        if let Some(error) = error {
            return frame.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.refresh(cx)),
            ));
        }
        if self.projects.data().is_none() {
            return frame.child(pane::loading(theme));
        }
        if self.project_rows().is_empty() {
            return frame.child(pane::empty("tasks", tt("issues.project.empty"), "", theme));
        }
        if self.filters.active {
            return frame.child(self.render_list(theme, cx));
        }
        frame.child(self.render_board(theme, cx))
    }
}
