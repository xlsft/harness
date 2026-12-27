//! Window-local virtual transcript over the current session's generated events.

mod cache;
mod content;
mod message;
mod preview;
mod review;
mod selection;
mod shell;
mod speech;
mod task;
mod thought;
mod time;
mod timeline;
mod tools;
mod user;

#[cfg(test)]
mod tests;

use std::{
    collections::{BTreeSet, HashSet},
    sync::{Arc, RwLock},
};

use gpui::{
    AnyElement, Context, EventEmitter, ListAlignment, ListState, Render, Task, Window, div, list,
    prelude::*, px,
};
use harness_locales::tt;
use harness_session::Session;
use harness_ui::{SANS, Theme, column};
use harness_wire::harness::agent::v1::{SessionInfo, session_event::Event};
use harness_workspace::{Command, Context as Capabilities, Placement, Registry};
use timeline::{Row, Timeline};

pub use harness_markdown::blocks as message_text;
pub use speech::{ReadAloud, Speech, last_answer};
pub use user::{message_quote, user_bubble};

/// A feature's latest event can be kept in chronological order or pinned after the conversation.
pub struct EventPresentation {
    /// Stable, unique module contribution ID.
    pub id: &'static str,
    /// Return None when this event belongs to a different contribution.
    pub placement: fn(&Event) -> Option<Placement>,
    /// Render the original event using current session data.
    pub render: fn(&Event, &Session) -> gpui::Div,
}

/// Text explicitly selected for editing or quoting, never a request to send.
pub struct AppendDraft {
    /// Authored text or a Markdown block quote.
    pub text: String,
}

/// Open a side conversation with this message as context, without sending it.
pub struct AskSideChat {
    /// Selected passage or authored message, excluding attachments and hidden reasoning.
    pub text: String,
}

/// A tool operation for the owning window to dispatch against its active session.
pub struct Invoke {
    /// Requested operation, revalidated against the current tool.
    pub command: Command,
    /// Identifier from this session's tool invocation.
    pub tool_use_id: String,
}

/// Virtual list and disclosure state, scoped to one window.
pub struct Transcript {
    registry: Arc<Registry>,
    presenters: &'static [EventPresentation],
    session: Option<Arc<RwLock<Session>>>,
    cache: cache::Cache,
    selection: selection::Selection,
    speech: Option<Speech>,
    read_hint: Option<speech::Hint>,
    side_chat: fn(&SessionInfo) -> bool,
    log_id: String,
    capabilities: Capabilities,
    timeline: Timeline,
    list: ListState,
    verbose: bool,
    toggled: HashSet<String>,
    collapsed: HashSet<(usize, usize)>,
    clock: Option<Task<()>>,
    busy: bool,
}

impl EventEmitter<Invoke> for Transcript {}
impl EventEmitter<AppendDraft> for Transcript {}
impl EventEmitter<AskSideChat> for Transcript {}

impl From<Arc<Registry>> for Transcript {
    fn from(registry: Arc<Registry>) -> Self {
        Self::new(registry)
    }
}

#[derive(PartialEq)]
enum Group {
    Parallel(usize),
    Feature(String),
}

impl Transcript {
    /// Build an empty list. The registry is shared across windows.
    pub fn new(registry: Arc<Registry>) -> Self {
        Self {
            registry,
            presenters: &[],
            session: None,
            cache: Default::default(),
            selection: Default::default(),
            speech: None,
            read_hint: None,
            side_chat: |_| false,
            log_id: String::new(),
            capabilities: Capabilities::default(),
            timeline: Timeline::default(),
            list: ListState::new(0, ListAlignment::Bottom, px(240.)),
            verbose: false,
            toggled: HashSet::new(),
            collapsed: HashSet::new(),
            clock: None,
            busy: false,
        }
    }

    /// Install static event contributions before attaching the transcript to a window.
    pub fn with_events(mut self, presenters: &'static [EventPresentation]) -> Self {
        let mut ids = HashSet::new();
        for presenter in presenters {
            assert!(
                !presenter.id.is_empty() && ids.insert(presenter.id),
                "invalid event contribution ID {}",
                presenter.id
            );
        }
        self.presenters = presenters;
        self
    }

    /// Use the window's side conversation availability check when offering a message quote.
    pub fn with_side_chat(mut self, available: fn(&SessionInfo) -> bool) -> Self {
        self.side_chat = available;
        self
    }

    /// Share the same tool declarations with the window's action dispatcher.
    pub fn registry(&self) -> &Arc<Registry> {
        &self.registry
    }

    /// Reset the window when its connection or selection is cleared.
    pub fn clear(&mut self, cx: &mut Context<Self>) {
        *self = Self {
            presenters: self.presenters,
            verbose: self.verbose,
            side_chat: self.side_chat,
            read_hint: self.read_hint,
            ..Self::new(self.registry.clone())
        };
        cx.notify();
    }

    /// Switch all tool disclosures while keeping the visible row anchored.
    pub fn toggle_verbose(&mut self, cx: &mut Context<Self>) {
        self.verbose = !self.verbose;
        self.toggled.clear();
        let anchor = self.list.logical_scroll_top();
        self.list.reset(self.timeline.rows.len());
        if anchor.item_ix < self.timeline.rows.len() {
            self.list.scroll_to(anchor);
        }
        cx.notify();
    }

    /// Disable session operations while the owning window awaits a reply.
    pub fn set_busy(&mut self, busy: bool, cx: &mut Context<Self>) {
        if self.busy != busy {
            self.busy = busy;
            cx.notify();
        }
    }

    /// Apply newly available events and update action eligibility without losing scroll position.
    pub fn sync(
        &mut self,
        session: Arc<RwLock<Session>>,
        capabilities: Capabilities,
        cx: &mut Context<Self>,
    ) {
        let Ok(current) = session.read() else {
            self.clear(cx);
            return;
        };
        let reset = !self
            .session
            .as_ref()
            .is_some_and(|active| Arc::ptr_eq(active, &session))
            || self.log_id != current.log_id()
            || self.timeline.seen > current.events().len();
        if reset {
            self.cache = Default::default();
            self.timeline = Timeline::default();
            self.toggled.clear();
            self.collapsed.clear();
            self.selection.clear();
            self.speech = None;
            self.clock = None;
            self.log_id = current.log_id().to_owned();
        }
        let dirty = self
            .timeline
            .append(current.events(), &self.registry, self.presenters);
        drop(current);
        if reset {
            self.list.reset(self.timeline.rows.len());
        } else {
            self.cache.invalidate_tools(
                &dirty,
                self.timeline.rows.len(),
                self.capabilities != capabilities,
            );
            self.resize(dirty);
        }
        if self.clock.is_none() && !self.timeline.rows.is_empty() {
            self.clock = Some(cx.spawn(async |view, cx| {
                loop {
                    gpui::Timer::after(std::time::Duration::from_secs(60)).await;
                    if view.update(cx, |_, cx| cx.notify()).is_err() {
                        break;
                    }
                }
            }));
        }
        self.session = Some(session);
        self.capabilities = capabilities;
        cx.notify();
    }

    fn resize(&self, mut dirty: BTreeSet<usize>) {
        let count = self.timeline.rows.len();
        let old = self.list.item_count();
        let shared = old.min(count);
        let anchor = self.list.logical_scroll_top();
        if old != count {
            self.list.splice(shared..old, count - shared);
        }
        // A tool joining or leaving a group also changes its neighbours' insets.
        for index in dirty.clone().range(..=shared) {
            if *index > 0 && matches!(self.timeline.rows.get(index - 1), Some(Row::Tool(_))) {
                dirty.insert(index - 1);
            }
            if matches!(self.timeline.rows.get(index + 1), Some(Row::Tool(_))) {
                dirty.insert(index + 1);
            }
        }
        for index in dirty.range(..shared) {
            self.list.splice(*index..*index + 1, 1);
        }
        if anchor.item_ix < shared && dirty.contains(&anchor.item_ix) {
            self.list.scroll_to(anchor);
        }
    }

    fn group(&self, session: &Session, index: usize) -> Option<Group> {
        if self.verbose {
            return None;
        }
        let Row::Tool(id) = self.timeline.rows.get(index)? else {
            return None;
        };
        if let Some(event) = self.timeline.parallel.get(id) {
            return Some(Group::Parallel(*event));
        }
        self.cache
            .groups
            .get(index, || self.registry.group(session.tool(id)?))
            .map(Group::Feature)
    }

    fn render_row(&self, index: usize, window: &mut Window, cx: &mut Context<Self>) -> AnyElement {
        let Some(current) = self
            .session
            .as_ref()
            .and_then(|session| session.read().ok())
            .filter(|session| session.log_id() == self.log_id)
        else {
            return div().into_any_element();
        };
        let body = match self.timeline.rows.get(index) {
            Some(Row::Event(i)) => match current.events().get(*i) {
                Some(frame)
                    if matches!(
                        frame.event,
                        Some(Event::AssistantMessage(_) | Event::UserMessage(_))
                    ) =>
                {
                    self.message(*i, frame, &current, window, cx)
                }
                Some(frame) => content::event(*i, frame.event.as_ref(), &self.cache),
                None => div(),
            },
            Some(Row::Presentation { module, event }) => current
                .events()
                .get(*event)
                .and_then(|frame| frame.event.as_ref())
                .map(|event| (self.presenters[*module].render)(event, &current))
                .unwrap_or_else(div),
            Some(Row::Shell(run)) => run.render(index, &current, cx),
            Some(Row::Streaming(stream)) => self.streaming(stream, cx),
            Some(Row::Tool(id)) => current
                .tool(id)
                .map(|call| self.card(index, id, call, window, cx))
                .unwrap_or_else(div),
            None => div(),
        };
        let group = self.group(&current, index);
        let first = group.is_none() || index == 0 || self.group(&current, index - 1) != group;
        let last = group.is_none() || self.group(&current, index + 1) != group;
        div()
            .w_full()
            .when(first, |view| view.pt(px(7.)))
            .when(last, |view| view.pb(px(8.)))
            .child(body.when(!first, |view| view.border_t_0()))
            .into_any_element()
    }
}

impl Render for Transcript {
    fn render(&mut self, _window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        self.cache.begin();
        let theme = Theme::current();

        let focus = self
            .selection
            .focus
            .get_or_insert_with(|| cx.focus_handle());
        let view = column()
            .track_focus(focus)
            .on_key_down(cx.listener(|this, event, _, cx| this.selection.keyboard(event, cx)))
            .on_mouse_up(
                gpui::MouseButton::Left,
                cx.listener(|this, _, _, _| this.selection.end()),
            )
            .on_mouse_up_out(
                gpui::MouseButton::Left,
                cx.listener(|this, _, _, _| this.selection.end()),
            )
            .size_full()
            .min_h_0()
            .min_w_0()
            .font_family(SANS)
            .text_size(px(13.))
            .line_height(px(21.))
            .text_color(theme.text);
        if self.timeline.rows.is_empty() {
            return view
                .items_center()
                .justify_center()
                .gap_2()
                .child(tt("transcript.empty.title"))
                .child(
                    div()
                        .text_color(theme.muted)
                        .child(tt("transcript.empty.hint")),
                );
        }
        view.child(
            list(
                self.list.clone(),
                cx.processor(|this, index, window, cx| this.render_row(index, window, cx)),
            )
            .size_full(),
        )
    }
}
