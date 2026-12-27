//! The search palette owns its query, selection and independent, cancellable result streams.

mod results;
#[cfg(test)]
mod tests;
mod view;

use std::time::Duration;

use gpui::{
    App, Context, Entity, Focusable, ScrollHandle, Subscription, Timer, WeakEntity, Window,
    prelude::*,
};
use harness_actions::Service;
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::tt;
use harness_session::Catalog;
use harness_wire::harness::{
    agent::v1::{
        SearchTranscriptsRequest, SearchTranscriptsResponse, SuggestFilesRequest,
        SuggestFilesResponse,
    },
    library::v1::{ListArtifactsRequest, ListArtifactsResponse, list_artifacts_request::Filter},
};

use super::{Command, Shell, panes::Pane, resource::Resource};

const SEARCH_DELAY: Duration = Duration::from_millis(200);
const SCOPE_LIMIT: usize = 50;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(super) enum Scope {
    All,
    Sessions,
    Code,
    Projects,
    Artifacts,
}

impl Scope {
    const TABS: [Self; 5] = [
        Self::All,
        Self::Sessions,
        Self::Code,
        Self::Projects,
        Self::Artifacts,
    ];

    fn label(self) -> &'static str {
        match self {
            Self::All => tt("common.filter.all"),
            Self::Sessions => tt("settings.sessions.title"),
            Self::Code => tt("search.scope.code"),
            Self::Projects => tt("search.scope.projects"),
            Self::Artifacts => Pane::Artifacts.title(),
        }
    }

    fn parse(raw: &str) -> (Option<Self>, &str) {
        let text = raw.trim();
        let prefix = text.split_whitespace().next().unwrap_or_default();
        let scope = match prefix.to_ascii_lowercase().as_str() {
            "@sessions" => Self::Sessions,
            "@code" => Self::Code,
            "@projects" => Self::Projects,
            "@artifacts" => Self::Artifacts,
            _ => return (None, text),
        };
        (Some(scope), text[prefix.len()..].trim_start())
    }

    fn includes(self, scope: Self) -> bool {
        self == Self::All || self == scope
    }

    fn limit(self, source: Self, query: &str) -> Option<i32> {
        if !self.includes(source) {
            return None;
        }
        let preview = match source {
            Self::Code if !query.is_empty() => 6,
            Self::Sessions if query.encode_utf16().count() >= 2 => 8,
            Self::Artifacts if self == Self::Artifacts || query.encode_utf16().count() >= 2 => 4,
            _ => return None,
        };
        Some(if self == source {
            SCOPE_LIMIT as i32
        } else {
            preview
        })
    }
}

#[derive(Clone, Debug, PartialEq, Eq)]
enum Target {
    Session(String),
    Transcript(String),
    File(String),
    Project(String),
    Artifact(String),
    New,
    Settings,
    Retry(Scope),
}

pub(super) struct Search {
    shell: WeakEntity<Shell>,
    previous: Option<gpui::WeakFocusHandle>,
    service: Service,
    sessions: Catalog,
    local: Option<String>,
    input: Entity<TextInput>,
    _subscriptions: [Subscription; 2],
    tab: Scope,
    selected: Option<Target>,
    busy: bool,
    scroll: ScrollHandle,
    files: Resource<SuggestFilesResponse>,
    transcripts: Resource<SearchTranscriptsResponse>,
    artifacts: Resource<ListArtifactsResponse>,
}

impl Shell {
    pub(super) fn open_search(&mut self, tab: Scope, window: &mut Window, cx: &mut Context<Self>) {
        if self
            .search
            .as_ref()
            .is_some_and(|view| view.read(cx).input.read(cx).composing())
        {
            return;
        }
        if let Some(search) = self.search.take() {
            search.read(cx).restore_focus(window);
            cx.notify();
            return;
        }
        self.sidebar.close_overlays();
        let shell = cx.entity();
        self.search = Some(cx.new(|cx: &mut Context<Search>| {
            let input = cx.new(|cx| {
                TextInput::single_line(
                    Placeholder::Localized(|| tt("common.action.search")),
                    window,
                    cx,
                )
            });
            let changed = cx.subscribe(&input, |this, _, _: &Changed, cx| this.refresh(cx));
            let updated = cx.observe(&shell, |this, shell, cx| {
                let shell = shell.read(cx);
                this.busy &= shell.busy();
                this.sessions = shell.sessions.clone();
                let local = shell.search_session();
                if this.local != local {
                    this.local = local;
                    this.refresh(cx);
                }
                cx.notify();
            });
            let mut search = Search {
                shell: shell.downgrade(),
                previous: window.focused(cx).map(|focus| focus.downgrade()),
                service: self.service(),
                sessions: self.sessions.clone(),
                local: self.search_session(),
                input,
                _subscriptions: [changed, updated],
                tab,
                selected: None,
                busy: false,
                scroll: ScrollHandle::new(),
                files: Resource::default(),
                transcripts: Resource::default(),
                artifacts: Resource::default(),
            };
            search.refresh(cx);
            search
        }));
        cx.notify();
    }

    fn search_session(&self) -> Option<String> {
        let session = self.active.as_ref()?.read().ok()?;
        let info = session.info()?;
        (!info.remote && !session.ended()).then(|| info.id.clone())
    }
}

impl Search {
    fn restore_focus(&self, window: &mut Window) {
        if let Some(previous) = self.previous.as_ref().and_then(|focus| focus.upgrade()) {
            previous.focus(window);
        }
    }

    fn query<'a>(&self, cx: &'a App) -> (Scope, &'a str) {
        let (scope, query) = Scope::parse(self.input.read(cx).value());
        (scope.unwrap_or(self.tab), query)
    }

    fn choose(&mut self, tab: Scope, window: &mut Window, cx: &mut Context<Self>) {
        let (scope, query) = Scope::parse(self.input.read(cx).value());
        if scope.is_some() {
            let text = query.to_owned();
            self.input
                .update(cx, |field, cx| field.set_value(text, window, cx));
        }
        self.tab = tab;
        self.input.read(cx).focus_handle(cx).focus(window);
        self.refresh(cx);
    }

    fn refresh(&mut self, cx: &mut Context<Self>) {
        self.selected = None;
        self.scroll.scroll_to_item(0);
        self.files.clear();
        self.transcripts.clear();
        self.artifacts.clear();
        for source in [Scope::Code, Scope::Sessions, Scope::Artifacts] {
            self.request(source, SEARCH_DELAY, cx);
        }
        cx.notify();
    }

    fn request(&mut self, source: Scope, delay: Duration, cx: &mut Context<Self>) {
        let (scope, query) = self.query(cx);
        let Some(limit) = scope.limit(source, query) else {
            return;
        };
        let query = query.to_owned();
        let service = self.service.clone();
        match source {
            Scope::Code => {
                let Some(session_id) = self.local.clone() else {
                    return;
                };
                self.files.load(cx, |this| &mut this.files, async move {
                    service
                        .suggest_files(SuggestFilesRequest {
                            session_id,
                            query,
                            limit,
                        })
                        .await
                });
            }
            Scope::Sessions => {
                self.transcripts
                    .load(cx, |this| &mut this.transcripts, async move {
                        Timer::after(delay).await;
                        service
                            .search_transcripts(SearchTranscriptsRequest { query, limit })
                            .await
                    })
            }
            Scope::Artifacts => self
                .artifacts
                .load(cx, |this| &mut this.artifacts, async move {
                    Timer::after(delay).await;
                    service
                        .list_artifacts(ListArtifactsRequest {
                            filter: Filter::All.into(),
                            query,
                            page_size: limit,
                            ..Default::default()
                        })
                        .await
                }),
            _ => {}
        }
    }

    fn activate(&mut self, target: Option<Target>, window: &mut Window, cx: &mut Context<Self>) {
        if let Some(Target::Retry(scope)) = target {
            self.request(scope, Duration::ZERO, cx);
            return;
        }
        let id = cx.entity_id();
        let _ = self.shell.clone().update(cx, |shell, cx| {
            if shell
                .search
                .as_ref()
                .is_none_or(|search| search.entity_id() != id)
            {
                return;
            }
            if target.is_some() && shell.busy() {
                self.busy = true;
                return;
            }
            self.restore_focus(window);
            shell.search = None;
            match target {
                Some(Target::Session(id) | Target::Transcript(id)) => {
                    if shell.selected.as_deref() != Some(&id) {
                        shell.navigate(Command::Open(id), cx);
                    } else if shell.page.is_some() {
                        shell.resume_current_session(window, cx);
                    }
                }
                Some(Target::New) => {
                    shell.new_session(window, cx);
                }
                Some(Target::Project(folder)) => {
                    if shell.new_session(window, cx) {
                        shell.choose_folder(folder, cx);
                    }
                }
                Some(Target::Settings) => shell.open_settings(None, window, cx),
                Some(Target::File(path))
                    if self.local.is_some() && self.local == shell.search_session() =>
                {
                    shell.open_target(Pane::Files, &path, window, cx);
                }
                Some(Target::Artifact(id)) => shell.open_target(Pane::Artifacts, &id, window, cx),
                _ => {}
            }
            cx.notify();
        });
        if self.busy {
            cx.notify();
        }
    }
}
