use std::collections::HashMap;

use harness_locales::{format_tt, tt};
use harness_session::Catalog;
use harness_ui::Theme;
use harness_wire::harness::agent::v1::{SessionInfo, SessionStatus};

use super::{SCOPE_LIMIT, Scope, Search, Target};
use crate::{
    navigation::title,
    panes::{Pane, artifact_appearance},
    resource::Resource,
    sidebar::basename,
};

const ATTENTION_LIMIT: usize = 4;
const RECENT_LIMIT: usize = 30;
const SESSION_PREVIEW: usize = 6;
const PROJECT_PREVIEW: usize = 4;

pub(super) enum Line {
    Heading(&'static str),
    Empty(&'static str),
    Loading,
    Item {
        target: Target,
        glyph: &'static str,
        label: String,
        hint: String,
    },
}

impl Line {
    pub(super) fn target(&self) -> Option<&Target> {
        match self {
            Self::Item { target, .. } => Some(target),
            _ => None,
        }
    }
}

#[derive(Default)]
pub(super) struct Results(pub(super) Vec<Line>);

fn matches(text: &str, needle: &str) -> bool {
    let mut chars = text.chars().flat_map(char::to_lowercase);
    needle.chars().all(|letter| chars.any(|c| c == letter))
}

fn location(path: &str) -> &str {
    path.strip_prefix("/Users/")
        .and_then(|rest| rest.split_once('/'))
        .map_or(path, |(_, relative)| relative)
}

fn session_icon(remote: bool) -> &'static str {
    if remote { "monitor" } else { "chat" }
}

impl Results {
    fn add(&mut self, heading: &'static str, item: Line) {
        let current = self.0.iter().rev().find_map(|line| match line {
            Line::Heading(label) => Some(*label),
            _ => None,
        });
        if current != Some(heading) {
            self.0.push(Line::Heading(heading));
        }
        self.0.push(item);
    }

    fn status<T: 'static>(&mut self, heading: &'static str, source: Scope, resource: &Resource<T>) {
        if let Some(error) = resource.error() {
            self.add(
                heading,
                Line::Item {
                    target: Target::Retry(source),
                    glyph: "retry",
                    label: tt("common.action.tryAgain").into(),
                    hint: error.into(),
                },
            );
        } else if resource.loading() {
            self.add(heading, Line::Loading);
        }
    }

    pub(super) fn local(&mut self, catalog: &Catalog, scope: Scope, needle: &str) {
        if !scope.includes(Scope::Sessions) {
            return;
        }
        let mut attention = Vec::new();
        if needle.is_empty() {
            attention.extend(
                catalog
                    .iter()
                    .filter(|info| {
                        info.unread
                            || matches!(
                                info.status(),
                                SessionStatus::NeedsInput | SessionStatus::Error
                            )
                    })
                    .take(ATTENTION_LIMIT)
                    .map(|info| info.id.as_str()),
            );
        }
        let limit = if scope == Scope::All {
            SESSION_PREVIEW
        } else if needle.is_empty() {
            RECENT_LIMIT
        } else {
            SCOPE_LIMIT
        };
        let session = |info: &SessionInfo| Line::Item {
            target: Target::Session(info.id.clone()),
            glyph: session_icon(info.remote),
            label: title(info).into(),
            hint: if info.no_folder {
                tt("workspace.folder.none")
            } else {
                basename(&info.cwd)
            }
            .into(),
        };
        for id in &attention {
            if let Some(info) = catalog.get(id) {
                self.add(tt("search.group.attention"), session(info));
            }
        }
        let heading = if needle.is_empty() {
            tt("search.group.recents")
        } else {
            Scope::Sessions.label()
        };
        for info in catalog
            .iter()
            .filter(|info| {
                !attention.contains(&info.id.as_str())
                    && (needle.is_empty()
                        || matches(&format!("{} {}", info.title, basename(&info.cwd)), needle))
            })
            .take(limit)
        {
            self.add(heading, session(info));
        }
    }

    fn projects(&mut self, catalog: &Catalog, scope: Scope, needle: &str) {
        let mut counts = HashMap::new();
        let mut folders = Vec::new();
        for info in catalog
            .iter()
            .filter(|i| !i.remote && !i.no_folder && !i.cwd.is_empty())
        {
            let count = counts.entry(&info.cwd).or_insert(0usize);
            if *count == 0 {
                folders.push(&info.cwd);
            }
            *count += 1;
        }
        let limit = if scope == Scope::All {
            PROJECT_PREVIEW
        } else {
            SCOPE_LIMIT
        };
        for folder in folders
            .into_iter()
            .filter(|cwd| matches(basename(cwd), needle))
            .take(limit)
        {
            let count = counts[folder];
            let path = location(folder);
            let display = if path == folder {
                folder.clone()
            } else {
                format!("~/{path}")
            };
            let hint = if count == 1 {
                format_tt("search.project.single", &[&display])
            } else {
                format_tt("search.project.multiple", &[&display, &count])
            };
            self.add(
                Scope::Projects.label(),
                Line::Item {
                    target: Target::Project(folder.clone()),
                    glyph: "folder",
                    label: basename(folder).into(),
                    hint,
                },
            );
        }
    }

    pub(super) fn active(&self, selected: Option<&Target>) -> Option<usize> {
        let mut choices = self
            .0
            .iter()
            .enumerate()
            .filter_map(|(i, line)| line.target().map(|target| (i, target)));
        let first = choices.next()?;
        Some(
            choices
                .find(|(_, target)| Some(*target) == selected)
                .unwrap_or(first)
                .0,
        )
    }

    pub(super) fn step(&self, selected: Option<&Target>, forward: bool) -> Option<usize> {
        let current = self.active(selected)?;
        let count = self.0.len();
        (1..=count)
            .map(|step| (current + if forward { step } else { count - step }) % count)
            .find(|i| self.0[*i].target().is_some())
    }
}

impl Search {
    pub(super) fn results(&self, theme: Theme, cx: &gpui::App) -> Results {
        let (scope, query) = self.query(cx);
        let needle: String = query
            .chars()
            .filter(|c| !c.is_whitespace())
            .flat_map(char::to_lowercase)
            .collect();
        let mut results = Results::default();
        if self.busy {
            results.0.push(Line::Empty(tt("common.status.busyRetry")));
        }
        results.local(&self.sessions, scope, &needle);
        let transcripts = tt("search.group.transcripts");
        if let Some(report) = self.transcripts.data() {
            for hit in &report.hits {
                let saved = self
                    .sessions
                    .get(&hit.session_id)
                    .map(|info| info.title.as_str())
                    .unwrap_or_default();
                let label = [saved, &hit.title]
                    .into_iter()
                    .find(|s| !s.is_empty())
                    .unwrap_or_else(|| tt("session.title.untitled"));
                results.add(
                    transcripts,
                    Line::Item {
                        target: Target::Transcript(hit.session_id.clone()),
                        glyph: session_icon(hit.remote),
                        label: label.into(),
                        hint: hit.snippet.clone(),
                    },
                );
            }
        }
        results.status(transcripts, Scope::Sessions, &self.transcripts);
        if scope == Scope::Code && (needle.is_empty() || self.local.is_none()) {
            results.add(
                Pane::Files.title(),
                Line::Empty(if self.local.is_none() {
                    tt("files.localSessionRequired")
                } else {
                    tt("search.code.hint")
                }),
            );
        }
        let code = Scope::Code.label();
        if let Some(files) = self.files.data() {
            for path in &files.paths {
                results.add(
                    code,
                    Line::Item {
                        target: Target::File(path.clone()),
                        glyph: "file",
                        label: basename(path).into(),
                        hint: path.clone(),
                    },
                );
            }
        }
        results.status(code, Scope::Code, &self.files);
        let artifacts = Scope::Artifacts.label();
        if let Some(report) = self.artifacts.data() {
            if report.artifacts.is_empty() && query.is_empty() {
                results.add(artifacts, Line::Empty(tt("search.artifacts.empty")));
            }
            for item in &report.artifacts {
                let (kind, glyph, _) = artifact_appearance(item.kind(), theme);
                let mut hint = kind.to_owned();
                if !item.mine {
                    hint.push_str(" · ");
                    hint.push_str(if item.owner_name.is_empty() {
                        tt("common.visibility.shared")
                    } else {
                        &item.owner_name
                    });
                }
                results.add(
                    artifacts,
                    Line::Item {
                        target: Target::Artifact(item.id.clone()),
                        glyph,
                        label: item.title.clone(),
                        hint,
                    },
                );
            }
        }
        results.status(artifacts, Scope::Artifacts, &self.artifacts);
        if scope == Scope::Projects || (scope == Scope::All && !needle.is_empty()) {
            results.projects(&self.sessions, scope, &needle);
        }
        if scope == Scope::All {
            for (target, glyph, label) in [
                (Target::New, "plus", tt("session.action.create")),
                (Target::Settings, "settings", Pane::Settings.title()),
            ] {
                if matches(label, &needle) {
                    results.add(
                        tt("common.action.menu"),
                        Line::Item {
                            target,
                            glyph,
                            label: label.into(),
                            hint: String::new(),
                        },
                    );
                }
            }
        }
        if results.0.is_empty() {
            results.0.push(Line::Empty(tt("common.filter.empty")));
        }
        results
    }
}
