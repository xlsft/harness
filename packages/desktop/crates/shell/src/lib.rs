//! The desktop window owns navigation, focus and drafts. All operations cross a typed channel.

mod attachments;
mod composer;
mod composer_view;
mod controls;
mod decisions;
mod dictation;
mod files;
mod folder;
mod goal;
mod header;
mod layout;
mod links;
mod login;
mod navigation;
mod page;
mod pane;
mod panes;
pub(crate) use panes::resource;
mod pet;
pub mod playback;
mod preferences;
mod scope;
mod search;
mod sidebar;
mod slash;
mod speech;
mod start;

use std::collections::HashSet;
use std::sync::{Arc, RwLock};

use async_channel::{Receiver, Sender, TrySendError};
use gpui::{Context, Entity, Focusable, Subscription, Task, Window, prelude::*};
use harness_input::{Changed, Placeholder, Submit, TextInput};
use harness_locales::tt;
use harness_session::{Catalog, Session};
use harness_transcript::{AppendDraft, Invoke, Transcript};
use harness_wire::harness::agent::v1::InitializeResponse;
use harness_workspace::{Command as Action, Registry};

use composer::Drafts;
use decisions::Decision;
pub use dictation::Recording;
pub use harness_actions::{Command, Update};
pub use layout::Layout;
pub use preferences::LanguageChanged;
pub use speech::AutoRead;

enum Screen {
    Connecting,
    Login {
        managed: bool,
        pending: bool,
    },
    Verification {
        uri: String,
        code: String,
        managed: bool,
    },
    Cancelling {
        managed: bool,
    },
    Offline(String),
    Upgrade(String),
    Sessions,
}

/// A single window with its own draft, focus and session selection.
pub struct Shell {
    commands: Sender<Command>,
    screen: Screen,
    server: Entity<TextInput>,
    sessions: Catalog,
    active_host: Option<String>,
    host_label: Option<String>,
    profile: Option<Arc<InitializeResponse>>,
    scope: Option<scope::AccountScope>,
    resume_scope: Option<scope::AccountScope>,
    controls: controls::Models,
    preferences: Option<preferences::Preferences>,
    settings: Option<gpui::AnyView>,
    search: Option<Entity<search::Search>>,
    sidebar: sidebar::Sidebar,
    sidebar_collapsed: bool,
    sidebar_width: gpui::Pixels,
    page: Option<page::Page>,
    panes: pane::Host,
    folder: folder::Folder,
    history: navigation::History,
    selected: Option<String>,
    active: Option<Arc<RwLock<Session>>>,
    transcript: Entity<Transcript>,
    registry: Arc<Registry>,
    resolve_path: files::ResolvePath,
    revealing: bool,
    editor: Entity<TextInput>,
    slash: slash::Menu,
    slash_actions: slash::Actions,
    drafts: Drafts,
    goal: goal::Controls,
    dictation: dictation::Dictation,
    reader: speech::Reader,
    decision: Option<Decision>,
    pending_link: Option<harness_links::DeepLink>,
    linked: HashSet<String>,
    linked_draft: bool,
    resolving: bool,
    navigating: bool,
    show_sidebar: bool,
    focus_composer: bool,
    error: Option<String>,
    _updates: Task<()>,
    _subscriptions: Vec<Subscription>,
}

impl Shell {
    /// Connect one window to the app's command queue and ordered updates.
    pub fn new(
        commands: Sender<Command>,
        updates: Receiver<Update>,
        transcript: impl Into<Transcript>,
        window: &mut Window,
        cx: &mut Context<Self>,
        resolve_path: files::ResolvePath,
    ) -> Self {
        let transcript = transcript
            .into()
            .with_read_hint(speech::read_hint)
            .with_side_chat(|info| pane::available(panes::Pane::SideChats, info));
        let registry = transcript.registry().clone();
        let transcript = cx.new(|_| transcript);
        let server = cx.new(|cx| {
            TextInput::single_line("https://harness.example.com", window, cx)
                .comfortable()
                .filled()
        });
        let editor = cx.new(|cx| {
            TextInput::embedded(
                Placeholder::Localized(|| tt("composer.input.placeholder")),
                window,
                cx,
            )
        });
        let subscriptions = vec![
            harness_ui::Theme::observe(window),
            cx.on_release(|_, cx| playback::stop(cx)),
            cx.observe_global::<playback::Playback>(|this, cx| this.sync_speech(cx)),
            cx.subscribe(
                &transcript,
                |this, _, answer: &harness_transcript::ReadAloud, cx| {
                    this.read_answer(answer, cx);
                },
            ),
            cx.subscribe_in(
                &transcript,
                window,
                |this, _, event: &harness_transcript::AskSideChat, window, cx| {
                    this.quote_side_chat(&event.text, window, cx);
                },
            ),
            cx.subscribe(&transcript, |this, _, event: &Invoke, cx| {
                this.invoke(event, cx)
            }),
            cx.subscribe_in(
                &transcript,
                window,
                |this, _, event: &AppendDraft, window, cx| {
                    if !this.busy()
                        && this
                            .active
                            .as_ref()
                            .and_then(|active| active.read().ok())
                            .is_some_and(|session| session.writable())
                    {
                        this.append_draft(&event.text, window, cx);
                        this.editor.read(cx).focus_handle(cx).focus(window);
                    }
                },
            ),
            cx.subscribe(&transcript, Self::stop_user_shell),
            cx.subscribe(&editor, |this, _, _: &Submit, cx| this.send(cx)),
            cx.subscribe(&editor, |this, _, event: &harness_input::Pasted, cx| {
                this.paste_attachment(&event.0, cx)
            }),
            cx.subscribe(&server, |this, _, _: &Submit, cx| this.login(cx)),
            cx.subscribe(&editor, |this, _, _: &Changed, cx| this.edit_draft(cx)),
            cx.subscribe(&editor, |this, _, _: &harness_input::Moved, cx| {
                this.refresh_slash(cx)
            }),
            cx.subscribe(&server, |_, _, _: &Changed, cx| cx.notify()),
        ];
        let updates = cx.spawn_in(window, async move |view, cx| {
            while let Ok(update) = updates.recv().await {
                if view
                    .update_in(cx, |this, window, cx| this.apply(update, window, cx))
                    .is_err()
                {
                    return;
                }
            }
            let _ = view.update(cx, |this, cx| {
                this.settings = None;
                this.reset_preferences(cx);
                this.sidebar.disconnect();
                this.dictation.cancel();
                this.stop_speech(cx);
                this.page = None;
                this.screen = Screen::Offline(tt("connection.error.closed").into());
                cx.notify();
            });
        });
        Self {
            commands,
            screen: Screen::Connecting,
            server,
            sessions: Catalog::default(),
            active_host: None,
            host_label: None,
            profile: None,
            scope: None,
            resume_scope: None,
            controls: controls::Models::new(window, cx),
            preferences: None,
            settings: None,
            search: None,
            sidebar: Default::default(),
            sidebar_collapsed: false,
            sidebar_width: gpui::px(navigation::SIDEBAR_WIDTH),
            page: None,
            panes: pane::Host::new(cx),
            folder: Default::default(),
            history: Default::default(),
            selected: None,
            active: None,
            transcript,
            registry,
            resolve_path,
            revealing: false,
            editor,
            slash: Default::default(),
            slash_actions: Default::default(),
            drafts: Drafts::default(),
            goal: Default::default(),
            dictation: Default::default(),
            reader: Default::default(),
            decision: None,
            pending_link: None,
            linked: HashSet::new(),
            linked_draft: false,
            resolving: false,
            navigating: false,
            show_sidebar: false,
            focus_composer: false,
            error: None,
            _updates: updates,
            _subscriptions: subscriptions,
        }
    }

    /// Whether quitting could interrupt known local work, including deselected sessions.
    pub fn has_active_work(&self) -> bool {
        let current = self.active.as_ref().and_then(|session| session.read().ok());
        self.drafts.sending() || self.sessions.has_active_work(current.as_deref())
    }

    fn service(&self) -> harness_actions::Service {
        harness_actions::Service::new(self.commands.clone())
    }

    fn switch_host(&mut self, host: Option<String>, cx: &mut Context<Self>) -> bool {
        if self.busy() || self.active_host == host || !self.dispatch(Command::SwitchHost(host), cx)
        {
            return false;
        }
        self.navigating = true;
        self.screen = Screen::Connecting;
        cx.notify();
        true
    }

    fn busy(&self) -> bool {
        self.navigating || self.resolving || self.drafts.sending() || self.dictation.active()
    }

    fn dispatch(&mut self, command: Command, cx: &mut Context<Self>) -> bool {
        let locks_tools = self.active.is_some() && !matches!(command, Command::Deselect);
        self.error = match self.commands.try_send(command) {
            Ok(()) => None,
            Err(TrySendError::Closed(_)) => Some(tt("connection.error.closed").into()),
            Err(TrySendError::Full(_)) => Some(tt("common.status.busyRetry").into()),
        };
        if self.error.is_none() && locks_tools {
            self.transcript
                .update(cx, |view, cx| view.set_busy(true, cx));
        }
        cx.notify();
        self.error.is_none()
    }

    fn resolve(&mut self, command: Command, cx: &mut Context<Self>) {
        if !self.busy() {
            self.resolving = self.dispatch(command, cx);
        }
    }

    fn invoke(&mut self, event: &Invoke, cx: &mut Context<Self>) {
        let Some(session_id) = self.selected.clone() else {
            return;
        };
        let command = match event.command {
            Action::BackgroundToolCall => Command::Background {
                session_id,
                tool_use_id: event.tool_use_id.clone(),
            },
            Action::InterruptTurn => Command::Interrupt(session_id),
            Action::OpenFile => return self.reveal(&event.tool_use_id, cx),
        };
        self.resolve(command, cx);
    }

    fn select(&mut self, id: Option<String>, window: &mut Window, cx: &mut Context<Self>) {
        self.settings = None;
        self.search = None;
        self.dictation.cancel();
        self.stop_speech(cx);
        if self.editor.read(cx).value().is_empty() {
            if let Some(id) = &self.selected {
                self.linked.remove(id);
            } else {
                self.linked_draft = false;
            }
        }
        self.goal = Default::default();
        self.page = None;
        self.panes
            .switch(self.selected.as_deref(), id.as_deref(), self.scope);
        let draft = self.drafts.switch(
            self.selected.take(),
            self.editor.read(cx).value(),
            id.as_deref(),
        );
        self.history.visit(id.as_deref());
        self.folder.cancel();
        self.focus_composer = id.is_some();
        self.selected = id;
        self.editor.update(cx, |input, cx| {
            input.set_placeholder(
                if self.selected.is_some() {
                    self.drafts.mode.placeholder()
                } else {
                    Placeholder::Localized(|| tt("composer.input.placeholder"))
                },
                cx,
            );
            input.set_value(draft, window, cx);
        });
        if self.selected.is_none() && matches!(self.screen, Screen::Sessions) {
            self.editor.read(cx).focus_handle(cx).focus(window);
        }
        self.revealing = false;
        self.active = None;
        self.decision = None;
        self.transcript.update(cx, |view, cx| view.clear(cx));
        self.refresh_slash(cx);
    }

    fn clear_account(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.resume_scope = None;
        self.sessions = Catalog::default();
        self.sidebar.reset_account();
        self.folder.reset();
        self.editor
            .update(cx, |input, cx| input.set_value("", window, cx));
        self.linked.clear();
        self.linked_draft = false;
        self.drafts = Drafts::default();
    }

    fn apply(&mut self, update: Update, window: &mut Window, cx: &mut Context<Self>) {
        if matches!(
            update,
            Update::Host(_) | Update::Connecting | Update::Offline(_) | Update::SignedOut { .. }
        ) {
            self.select(None, window, cx);
            self.reset_preferences(cx);
            self.sidebar.disconnect();
            self.slash = Default::default();
            // Offline may be followed by several Connecting updates before the next profile.
            // Only a verified account can carry drafts across that interval.
            let had_profile = self.profile.take().is_some();
            if matches!(update, Update::Host(_) | Update::SignedOut { .. })
                || (had_profile && self.scope.is_none())
            {
                self.clear_account(window, cx);
            } else if had_profile {
                self.resume_scope = self.scope;
            }
            self.scope = None;
            self.controls.disconnect(window, cx);
            self.panes.clear();
            self.folder.recent.clear();
            self.history = Default::default();
            self.pending_link = None;
            self.navigating = false;
            self.resolving = false;
            self.show_sidebar = false;
            self.error = None;
            self.drafts.disconnect();
        }
        match update {
            Update::Host(host) => {
                if host.is_none() {
                    self.host_label = None;
                }
                self.active_host = host;
                self.screen = Screen::Connecting;
            }
            Update::SignedOut {
                server,
                managed,
                pending,
            } => {
                self.active_host = None;
                self.host_label = None;
                self.show_login(server, managed, pending, window, cx);
            }
            Update::Code { uri, code } => self.verify_login(uri, code, cx),
            Update::Upgrade(reason) => self.screen = Screen::Upgrade(reason),
            Update::Connecting => {
                self.error = None;
                self.screen = Screen::Connecting;
            }
            Update::Accounts { recent, managed } => self.set_accounts(recent, managed, window, cx),
            Update::Profile(profile) => {
                let next = scope::AccountScope::resolve(
                    self.active_account(),
                    &profile,
                    self.active_host.as_deref(),
                );
                if self
                    .resume_scope
                    .take()
                    .is_some_and(|previous| Some(previous) != next)
                {
                    self.clear_account(window, cx);
                }
                self.scope = next;
                self.sidebar.select_account(self.scope);
                self.profile = Some(Arc::from(profile));
            }
            Update::Folders(folders) => self.folder.recent = folders,
            Update::Catalog(sessions) => {
                let removed = sessions.len() < self.sessions.len();
                self.sessions = sessions;
                if self
                    .selected
                    .as_ref()
                    .is_some_and(|id| self.sessions.get(id).is_none_or(|info| info.archived))
                {
                    self.select(None, window, cx);
                }
                if removed {
                    self.drafts.retain_sessions(&self.sessions);
                    self.linked.retain(|id| self.sessions.get(id).is_some());
                }
            }
            Update::Connected(sessions) => {
                if self.drafts.options.engine.starts_with("acp:") {
                    self.refresh_agents(false, cx);
                }
                self.refresh_preferences(cx);
                self.navigating = false;
                self.sessions = sessions;
                self.screen = Screen::Sessions;
                self.restore_projects(cx);
                self.refresh_slash(cx);
                self.editor.read(cx).focus_handle(cx).focus(window);
            }
            Update::Opening(id) => {
                if self.drafts.sending() {
                    self.folder.reset();
                    if std::mem::take(&mut self.linked_draft) {
                        self.linked.insert(id.clone());
                    }
                }
                self.opened_draft(&id, cx);
                self.select(Some(id), window, cx);
                self.apply_link(window, cx);
                self.navigating = false;
            }
            Update::Session(session) => {
                let Ok(data) = session.read() else {
                    self.apply(
                        Update::Offline(tt("session.error.unavailable").into()),
                        window,
                        cx,
                    );
                    return;
                };
                if self.selected.as_deref() != Some(data.id())
                    || !matches!(self.screen, Screen::Sessions)
                {
                    return;
                }
                self.observe_preferences(&data, cx);
                self.observe_answers(&data, cx);
                if !data.writable() || data.turn_running() {
                    self.dictation.cancel();
                }
                let availability = files::availability(&data, self.active_host.as_deref());
                if self.focus_composer && data.writable() {
                    self.focus_composer = false;
                    self.editor.read(cx).focus_handle(cx).focus(window);
                }
                self.sync_decision(&data, window, cx);
                drop(data);
                self.transcript
                    .update(cx, |view, cx| view.sync(session.clone(), availability, cx));
                self.active = Some(session);
                if self.suggestions_changed() {
                    self.refresh_slash(cx);
                }
                self.sync_pane(window, cx);
                self.submit_opened(cx);
            }
            Update::Sent(id) => {
                self.linked.remove(&id);
                if self.drafts.acknowledge(
                    &id,
                    self.selected.as_deref(),
                    self.editor.read(cx).value(),
                ) {
                    self.editor
                        .update(cx, |input, cx| input.set_value("", window, cx));
                    self.reset_mode(cx);
                    self.editor.read(cx).focus_handle(cx).focus(window);
                }
            }
            Update::Resolved => self.resolving = false,
            Update::Error(error) => {
                self.history.cancel();
                if matches!(
                    self.pending_link,
                    Some(harness_links::DeepLink::Session { .. })
                ) {
                    self.pending_link = None;
                }
                self.resolving = false;
                self.navigating = false;
                self.drafts.failed();
                if let Screen::Login { pending, .. } = &mut self.screen {
                    *pending = false;
                }
                self.error = Some(error);
            }
            Update::Offline(error) => {
                self.screen = Screen::Offline(error);
            }
        }
        if !self.busy() && !self.revealing {
            self.apply_slash_action(window, cx);
            self.transcript
                .update(cx, |view, cx| view.set_busy(false, cx));
        }
        cx.notify();
    }
}
