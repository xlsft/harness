//! Window-local virtual transcript over the current session's generated events.

mod content;
mod timeline;
mod tools;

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
use harness_workspace::{Command, Context as Capabilities, Registry};
use timeline::{Row, Timeline};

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
    session: Option<Arc<RwLock<Session>>>,
    log_id: String,
    capabilities: Capabilities,
    timeline: Timeline,
    list: ListState,
    expanded: HashSet<String>,
    copied: Option<(usize, Task<()>)>,
    busy: bool,
}

impl EventEmitter<Invoke> for Transcript {}

impl Transcript {
    /// Build an empty list. The registry is shared across windows.
    pub fn new(registry: Arc<Registry>) -> Self {
        Self {
            registry,
            session: None,
            log_id: String::new(),
            capabilities: Capabilities::default(),
            timeline: Timeline::default(),
            list: ListState::new(0, ListAlignment::Bottom, px(240.)),
            expanded: HashSet::new(),
            copied: None,
            busy: false,
        }
    }

    /// Reset the window when its connection or selection is cleared.
    pub fn clear(&mut self, cx: &mut Context<Self>) {
        *self = Self::new(self.registry.clone());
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
            self.timeline = Timeline::default();
            self.expanded.clear();
            self.copied = None;
            self.log_id = current.log_id().to_owned();
        }
        let dirty = self.timeline.append(current.events());
        drop(current);
        if reset {
            self.list.reset(self.timeline.rows.len());
        } else {
            self.resize(dirty);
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

    fn group(&self, session: &Session, index: usize) -> Option<String> {
        let Row::Tool(id) = self.timeline.rows.get(index)? else {
            return None;
        };
        self.registry.group(session.tool(id)?)
    }

    fn render_row(&self, index: usize, cx: &mut Context<Self>) -> AnyElement {
        let theme = Theme::dark();
        let Some(current) = self
            .session
            .as_ref()
            .and_then(|session| session.read().ok())
            .filter(|session| session.log_id() == self.log_id)
        else {
            return div().into_any_element();
        };
        let body = match self.timeline.rows.get(index) {
            Some(Row::Event(i)) => self.event(
                *i,
                current
                    .events()
                    .get(*i)
                    .and_then(|frame| frame.event.as_ref()),
                theme,
                cx,
            ),
            Some(Row::Streaming(blocks)) => content::streaming(blocks, theme),
            Some(Row::Tool(id)) => current
                .tool(id)
                .map(|call| self.card(index, id, call, theme, cx))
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
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::dark();
        let view = column()
            .flex_1()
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
                .child(tt("Start the conversation"))
                .child(
                    div()
                        .text_color(theme.muted)
                        .child(tt("Send a message below to begin.")),
                );
        }
        view.child(
            list(
                self.list.clone(),
                cx.processor(|this, index, _, cx| this.render_row(index, cx)),
            )
            .size_full(),
        )
    }
}
