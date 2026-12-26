//! Device-local folder bindings for the active issue workspace.

use std::path::Path;

use gpui::Context;
use harness_actions::Service;
use harness_locales::{format_tt, tt};
use harness_ui::{Menu, MenuItem, menu_item};
use harness_wire::harness::{
    agent::v1::{
        FolderProject, ListFolderProjectsRequest, SetFolderProjectRequest, SetFolderProjectResponse,
    },
    library::v1::{ListProjectsRequest, Project},
};

use crate::{Shell, panes::resource::Resource};

#[derive(Default)]
pub(crate) struct Projects {
    active: String,
    catalog: Resource<Catalog>,
    binding: Resource<SetFolderProjectResponse>,
}

#[derive(Default)]
pub(super) struct Catalog {
    projects: Vec<Project>,
    links: Vec<FolderProject>,
}

impl Catalog {
    async fn load(service: Service) -> Result<Self, String> {
        let projects = service
            .list_projects(ListProjectsRequest {})
            .await?
            .projects;
        let links = service
            .list_folder_projects(ListFolderProjectsRequest {})
            .await?
            .links;
        Ok(Self { projects, links })
    }

    fn link(&self, path: &str) -> Option<&FolderProject> {
        self.links
            .iter()
            .filter(|link| {
                Path::new(&link.folder).is_absolute() && Path::new(path).starts_with(&link.folder)
            })
            .max_by_key(|link| link.folder.len())
    }
}

impl Projects {
    fn choices(&self, path: &str, cx: &Context<Shell>) -> Vec<MenuItem> {
        let mut rows = Vec::new();
        if let Some(error) = self.binding.error() {
            rows.push(menu_item(tt("issues.folder.linkError")).description(error.to_owned()));
        }
        let Some(catalog) = self.catalog.data() else {
            rows.push(menu_item(
                self.catalog
                    .error()
                    .unwrap_or(tt("common.status.loading"))
                    .to_owned(),
            ));
            return rows;
        };
        let link = catalog.link(path);
        if catalog.projects.is_empty() {
            rows.push(menu_item(tt("issues.project.empty")));
        }
        let choice = |label: String, project_id: String| {
            let folder = path.to_owned();
            menu_item(label)
                .disabled(self.binding.loading())
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.bind_project(
                        SetFolderProjectRequest {
                            folder: folder.clone(),
                            project_id: project_id.clone(),
                        },
                        cx,
                    );
                }))
        };
        for project in &catalog.projects {
            let label = match project.local.as_ref().or(project.metadata.as_ref()) {
                Some(metadata) => format!("{} · {}", metadata.ticker, metadata.name),
                None => project.id.clone(),
            };
            let mut item = choice(label, project.id.clone()).debug_id("group-link");
            if let Some(link) = link.filter(|link| link.project_id == project.id) {
                item = item.selected(true);
                if link.folder != path {
                    item = item.description(format_tt("issues.folder.inherited", &[&link.folder]));
                }
            }
            rows.push(item);
        }
        if link.is_some_and(|link| link.folder == path) {
            rows.push(
                choice(tt("common.action.unlink").into(), String::new()).debug_id("group-unlink"),
            );
        }
        rows
    }
}

impl Shell {
    pub(super) fn project_actions(&self, menu: Menu, path: &str, cx: &Context<Self>) -> Menu {
        if path.is_empty() {
            return menu;
        }
        let folder = path.to_owned();
        let menu = menu.on_open(cx.listener(move |this, _, _, cx| {
            this.sidebar.projects.active = folder.clone();
            this.refresh_projects(cx);
        }));
        if self.sidebar.projects.active != path {
            return menu;
        }
        let mut items = self.sidebar.projects.choices(path, cx).into_iter();
        let Some(first) = items.next() else {
            return menu;
        };
        menu.separator()
            .item(first.section(tt("issues.folder.project")))
            .items(items)
    }

    pub(super) fn refresh_projects(&mut self, cx: &mut Context<Self>) {
        if self.sidebar.projects.binding.loading() {
            return;
        }
        let service = self.service();
        self.sidebar.projects.catalog.refresh(
            cx,
            |owner| &mut owner.sidebar.projects.catalog,
            Catalog::load(service),
        );
        cx.notify();
    }

    fn bind_project(&mut self, request: SetFolderProjectRequest, cx: &mut Context<Self>) {
        if self.sidebar.projects.binding.loading() {
            return;
        }
        let service = self.service();
        self.sidebar.projects.catalog.cancel();
        self.sidebar.projects.binding.load_then(
            cx,
            |owner| &mut owner.sidebar.projects.binding,
            async move { service.set_folder_project(request).await },
            |owner, cx| owner.refresh_projects(cx),
        );
        cx.notify();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nearest_ancestor_wins_without_crossing_a_directory_boundary() {
        let catalog = Catalog {
            links: ["/work", "/work/repo"]
                .map(|folder| FolderProject {
                    folder: folder.into(),
                    project_id: folder.into(),
                })
                .into(),
            ..Default::default()
        };
        for (path, expected) in [
            ("/work/repo", Some("/work/repo")),
            ("/work/repo/src", Some("/work/repo")),
            ("/work/repo-old", Some("/work")),
            ("/worker/repo", None),
            ("", None),
        ] {
            assert_eq!(
                catalog.link(path).map(|link| link.folder.as_str()),
                expected
            );
        }
    }
}
