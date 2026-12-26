use super::{LIMIT, Menu, Shell};
use crate::{Screen, resource::Resource};
use gpui::Context;
use harness_locales::tt;
use harness_wire::harness::agent::v1::{
    ListDirectoryRequest, ListDirectoryResponse, ListMcpCommandsRequest, ListMcpCommandsResponse,
    ListMcpResourcesRequest, ListMcpResourcesResponse, ListSlashCommandsRequest,
    ListSlashCommandsResponse, McpCommand, McpResourceMention, SlashCommand, SuggestFilesRequest,
    SuggestFilesResponse,
};
use harness_workspace::slash::{eligible, kind, ranked};

#[derive(Default)]
pub(super) struct Catalog {
    commands: Resource<ListSlashCommandsResponse>,
    prompts: Resource<ListMcpCommandsResponse>,
    files: Resource<SuggestFilesResponse>,
    resources: Resource<ListMcpResourcesResponse>,
    directory: Resource<ListDirectoryResponse>,
}

#[derive(Clone, PartialEq)]
pub(super) struct Target {
    request: ListSlashCommandsRequest,
    revision: Option<(String, u64)>,
    agent: bool,
}

#[derive(PartialEq)]
pub(super) enum Choice {
    Slash(Box<SlashCommand>),
    Prompt(McpCommand),
    Path(String),
    Resource(McpResourceMention),
    Browse,
}

impl Choice {
    pub(super) fn text(&self) -> String {
        match self {
            Self::Slash(command) => format!("/{}", command.name),
            Self::Prompt(prompt) => prompt.command.clone(),
            Self::Path(path) => format!("@{path}"),
            Self::Resource(resource) => resource.mention.clone(),
            Self::Browse => tt("session.folder.browse").to_owned(),
        }
    }

    pub(super) fn label(&self) -> String {
        match self {
            Self::Path(path) => {
                let base = crate::sidebar::basename(path);
                if path.ends_with('/') {
                    format!("{base}/")
                } else {
                    base.to_owned()
                }
            }
            _ => self.text(),
        }
    }

    pub(super) fn detail(&self) -> String {
        match self {
            Self::Slash(command) => [command.argument_hint.as_str(), command.description.as_str()]
                .into_iter()
                .filter(|s| !s.is_empty())
                .collect::<Vec<_>>()
                .join(" · "),
            Self::Prompt(prompt) if prompt.description.is_empty() => prompt.title.clone(),
            Self::Prompt(prompt) => prompt.description.clone(),
            Self::Path(path) => path
                .trim_end_matches('/')
                .rsplit_once('/')
                .map_or("", |(parent, _)| parent)
                .to_owned(),
            Self::Resource(resource) if resource.description.is_empty() => resource.name.clone(),
            Self::Resource(resource) => resource.description.clone(),
            Self::Browse => tt("composer.mention.chooseFolder").to_owned(),
        }
    }

    pub(super) fn tag(&self) -> &'static str {
        match self {
            Self::Slash(command) => kind(command),
            Self::Prompt(_) | Self::Resource(_) => "MCP",
            _ => "",
        }
    }

    pub(super) fn icon(&self) -> Option<&'static str> {
        match self {
            Self::Browse => Some("folder"),
            Self::Path(path) => Some(if path.ends_with('/') {
                "folder"
            } else {
                "file"
            }),
            Self::Resource(_) => Some("box"),
            _ => None,
        }
    }
}

fn folder_lookup(cwd: &str, query: &str) -> (String, String, String) {
    let (sub, needle) = query.split_at(query.rfind('/').map_or(0, |i| i + 1));
    let path = if sub.starts_with('/') {
        sub.to_owned()
    } else {
        format!("{}/{sub}", cwd.trim_end_matches('/'))
    };
    let trimmed = path.trim_end_matches('/');
    (
        if trimmed.is_empty() {
            "/".to_owned()
        } else {
            trimmed.to_owned()
        },
        sub.to_owned(),
        needle.to_lowercase(),
    )
}

impl Menu {
    pub(super) fn error(&self) -> Option<&str> {
        let catalog = &self.catalog;
        catalog
            .commands
            .error()
            .or(catalog.files.error())
            .or(catalog.directory.error())
    }

    pub(super) fn loading(&self) -> bool {
        let catalog = &self.catalog;
        catalog.commands.loading()
            || catalog.files.loading()
            || catalog.directory.loading()
            || catalog.prompts.loading()
            || catalog.resources.loading()
    }

    fn filter(&mut self) {
        self.options.clear();
        self.selected = 0;
        let Some(target) = self.target.as_ref() else {
            return;
        };
        let active = !target.request.session_id.is_empty();
        if let Some(query) = self.query.strip_prefix('@') {
            if active {
                if let Some(files) = self.catalog.files.data() {
                    self.options
                        .extend(files.paths.iter().take(2).cloned().map(Choice::Path));
                }
                if let Some(resources) = self.catalog.resources.data() {
                    self.options.extend(
                        resources
                            .resources
                            .iter()
                            .take(4)
                            .cloned()
                            .map(Choice::Resource),
                    );
                }
            } else if target.request.cwd.is_empty() {
                self.options.push(Choice::Browse);
            } else if let Some(directory) = self.catalog.directory.data() {
                let (_, sub, needle) = folder_lookup(&target.request.cwd, query);
                self.options.extend(
                    directory
                        .entries
                        .iter()
                        .filter(|entry| entry.name.to_lowercase().contains(&needle))
                        .take(LIMIT)
                        .map(|entry| Choice::Path(format!("{sub}{}/", entry.name))),
                );
            }
            return;
        }
        enum Entry<'a> {
            Command(&'a SlashCommand),
            Prompt(&'a McpCommand),
        }
        let commands = self
            .catalog
            .commands
            .data()
            .into_iter()
            .flat_map(|data| &data.commands)
            .filter(|command| eligible(command, active))
            .map(Entry::Command);
        let prompts = self
            .catalog
            .prompts
            .data()
            .into_iter()
            .flat_map(|data| &data.commands)
            .map(Entry::Prompt);
        let hits = ranked(commands.chain(prompts), &self.query, |item| match item {
            Entry::Command(cmd) => &cmd.name,
            Entry::Prompt(prompt) => &prompt.command,
        });
        self.options
            .extend(hits.into_iter().take(LIMIT).map(|hit| match hit {
                Entry::Command(command) => Choice::Slash(Box::new(command.clone())),
                Entry::Prompt(prompt) => Choice::Prompt(prompt.clone()),
            }));
    }
}

impl Shell {
    fn suggestion_target(&self) -> Option<Target> {
        if !matches!(self.screen, Screen::Sessions) {
            return None;
        }
        if let Some(id) = &self.selected {
            let active = self.active.as_ref()?.read().ok()?;
            if active.id() != id || !active.writable() {
                return None;
            }
            let agent = active.info().is_some_and(|info| {
                info.acp.is_some() || !matches!(info.engine.as_str(), "" | "harness")
            });
            return Some(Target {
                request: ListSlashCommandsRequest {
                    session_id: id.clone(),
                    cwd: String::new(),
                },
                revision: Some((active.log_id().to_owned(), active.mcp_revision())),
                agent,
            });
        }
        let engine = self.drafts.options.engine.as_str();
        Some(Target {
            request: ListSlashCommandsRequest {
                session_id: String::new(),
                cwd: self.folder.path().to_owned(),
            },
            revision: None,
            agent: !matches!(engine, "" | "harness"),
        })
    }

    pub(crate) fn suggestions_changed(&self) -> bool {
        !self.slash.query.is_empty() && self.slash.target != self.suggestion_target()
    }

    pub(crate) fn refresh_slash(&mut self, cx: &mut Context<Self>) {
        cx.notify();
        let Some(query) = self.slash_token(cx).map(str::to_owned) else {
            self.slash = Menu::default();
            return;
        };
        let target = self.suggestion_target();
        if self.slash.target == target
            && self.slash.error().is_none()
            && (self.slash.query == query
                || self.slash.query.starts_with('/') && query.starts_with('/'))
        {
            self.slash.query = query;
            self.slash.filter();
            return;
        }
        self.slash = Menu {
            query,
            target: target.clone(),
            ..Menu::default()
        };
        let Some(target) = target else { return };
        let service = self.service();
        let session_id = target.request.session_id.clone();
        let loaded = |this: &mut Shell, _: &mut Context<Shell>| this.slash.filter();
        let Some(query) = self.slash.query.strip_prefix('@') else {
            if session_id.is_empty() && target.agent {
                return;
            }
            self.slash.catalog.commands.load_then(
                cx,
                |this| &mut this.slash.catalog.commands,
                async move { service.list_slash_commands(target.request).await },
                loaded,
            );
            if !session_id.is_empty() && !target.agent {
                let service = self.service();
                self.slash.catalog.prompts.load_then(
                    cx,
                    |this| &mut this.slash.catalog.prompts,
                    async move {
                        service
                            .list_mcp_commands(ListMcpCommandsRequest { session_id })
                            .await
                    },
                    loaded,
                );
            }
            return;
        };
        if session_id.is_empty() {
            if target.request.cwd.is_empty() {
                return self.slash.filter();
            }
            let (path, _, _) = folder_lookup(&target.request.cwd, query);
            self.slash.catalog.directory.load_then(
                cx,
                |this| &mut this.slash.catalog.directory,
                async move {
                    service
                        .list_directory(ListDirectoryRequest {
                            path,
                            include_hidden: false,
                        })
                        .await
                },
                loaded,
            );
            return;
        }
        let files = SuggestFilesRequest {
            session_id: session_id.clone(),
            query: query.to_owned(),
            limit: LIMIT as i32,
        };
        self.slash.catalog.files.load_then(
            cx,
            |this| &mut this.slash.catalog.files,
            async move { service.suggest_files(files).await },
            loaded,
        );
        if !target.agent {
            let service = self.service();
            let request = ListMcpResourcesRequest {
                session_id,
                query: query.to_owned(),
                limit: 4,
            };
            self.slash.catalog.resources.load_then(
                cx,
                |this| &mut this.slash.catalog.resources,
                async move { service.list_mcp_resources(request).await },
                loaded,
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nested_folder_search_keeps_the_relative_mention() {
        assert_eq!(
            folder_lookup("/repo/", "src/Te"),
            ("/repo/src".into(), "src/".into(), "te".into())
        );
        assert_eq!(folder_lookup("/repo", "/Tmp/").0, "/Tmp");
        assert_eq!(folder_lookup("/", "").0, "/");
        let file = Choice::Path("src/文档/".into());
        assert_eq!(file.text(), "@src/文档/");
        assert_eq!(file.label(), "文档/");
        assert_eq!(file.detail(), "src");
    }
}
