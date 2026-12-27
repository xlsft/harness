//! A socket ticket is consumed once. A reconnect always acquires a fresh one.

use super::{Browser, PaneContext, Phase, surface::stream::Packet};
use gpui::{AsyncWindowContext, Context, Focusable, WeakEntity, Window};
use harness_actions::socket::{Frame, Host, retry_delay};
use harness_locales::tt;
use harness_wire::harness::agent::v1::{
    BrowserState, BrowserViewport, GetBrowserAvailabilityRequest, InstallBrowserRequest,
    ListBrowserTabsRequest, ListBrowserTabsResponse, OpenBrowserRequest,
};
use serde_json::Value;
use std::{
    future::poll_fn,
    pin::{Pin, pin},
    sync::Arc,
    task::Poll,
};

#[cfg(test)]
#[path = "test/fixtures/refresh.rs"]
mod tests;

// The socket does not correlate state or errors with a particular command.
// Serialize selections and keep the last click while confirmation is pending.
pub(super) struct Switch {
    target: String,
    next: Option<String>,
    closing: bool,
    timeout: Option<gpui::Task<()>>,
}

impl Switch {
    fn queued(target: String) -> Self {
        Self {
            target,
            next: None,
            closing: false,
            timeout: None,
        }
    }

    pub(super) fn desired(&self) -> &str {
        self.next.as_deref().unwrap_or(&self.target)
    }
}

const SWITCH_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(5);

impl Browser {
    pub(super) fn start(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.run(Phase::Opening, window, cx);
    }

    // Keep the page handle alive during a recoverable gap. Generic teardown
    // also runs on close and must never take focus from another pane.
    fn change_page(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.confirmation.is_none()
            && self
                .inspector
                .as_ref()
                .is_some_and(|tools| tools.focus.is_focused(window))
            && !self.stop.loading()
            && self.local()
        {
            self.focus.focus(window);
        }
        self.clear_surfaces(Some(window), cx);
    }

    fn detach(&mut self) {
        self.backlog.cancel();
        self.input = None;
        self.switching = None;
        self.confirmation = None;
        self.state = None;
        // Only a fresh browser snapshot can describe a recording after a disconnect.
        self.recording.clear();
    }

    pub(super) fn begin_reconnect(&mut self, window: &mut Window, cx: &mut Context<Self>) -> bool {
        if !self.local() || self.stop.loading() {
            return false;
        }
        self.change_page(window, cx);
        self.detach();
        self.phase = Phase::Reconnecting;
        cx.notify();
        true
    }

    pub(super) fn install(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.phase.download_version().is_some() {
            self.run(Phase::Installing(Default::default()), window, cx);
        }
    }

    fn run(&mut self, phase: Phase, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy() || !self.local() {
            return;
        }
        self.reader = None;
        self.detach();
        self.stop.clear();
        self.clear.clear();
        self.notice = None;
        self.clear_surfaces(Some(window), cx);
        let viewport = self.viewport.opening();
        let installing = matches!(phase, Phase::Installing(_));
        self.phase = phase;
        let ctx = self.ctx.clone();
        self.reader = Some(cx.spawn_in(window, async move |pane, cx| {
            let phase = match watch(&ctx, &pane, cx, installing, viewport).await {
                Ok(phase) => phase,
                Err(error) => Phase::Failed(error),
            };
            let _ = pane.update_in(cx, |pane, window, cx| {
                pane.phase = phase;
                pane.detach();
                pane.clear_surfaces(Some(window), cx);
                cx.notify();
            });
        }));
        cx.notify();
    }

    pub(super) fn send(&mut self, command: Value, cx: &mut Context<Self>) -> bool {
        if self.input.is_none() {
            return false;
        }
        let selection = (command["type"] == "switchTab")
            .then(|| command["tab"].as_str())
            .flatten();
        let pointer = command["type"] == "mouse";
        let release = (pointer || command["type"] == "key") && command["event"] == "up";
        if !self.local() || (self.busy() && !release) {
            return false;
        }
        // The old snapshot retires on announcement, before the typed reply arrives.
        if let (Some(id), Some(pending)) = (selection, &mut self.switching) {
            self.backlog.closing.clear();
            pending.next = (pending.target != id).then(|| id.to_owned());
            return true;
        }
        let Some(state) = &self.state else {
            return false;
        };
        if let Some(id) = selection {
            if Self::selected_tab(state).is_some_and(|tab| tab.tab_id == id) {
                return true;
            }
            if self.pointer_captured() || self.held_keys() > 0 {
                return false;
            }
            self.backlog.closing.clear();
            self.switching = Some(Switch::queued(id.to_owned()));
            return self.flush_switch(cx);
        } else if self.switching.is_some()
            && matches!(
                command["type"].as_str(),
                Some("mouse" | "key" | "paste" | "devTools")
            )
        {
            // The page under the cursor can still be A after Chrome selected B.
            return false;
        }
        // This viewer is the only producer. Keep space for each accepted
        // physical press, even when a drag and keyboard input overlap.
        let button = (self.pointer_captured() && !(pointer && release))
            || (pointer && command["event"] == "down");
        let reserved = self.held_keys() + usize::from(button);
        self.deliver(&command, reserved, cx)
    }

    // Chrome can coalesce the selection and close into a single snapshot.
    // Keep the input barrier for a sent selection until that snapshot arrives.
    pub(super) fn tab_closing(&mut self, id: &str) {
        let Some(pending) = &mut self.switching else {
            return;
        };
        if pending.next.as_deref() == Some(id) {
            pending.next = None;
        }
        if pending.target == id {
            if pending.timeout.is_none() {
                self.switching = pending.next.take().map(Switch::queued);
            } else {
                pending.closing = true;
            }
        }
    }

    // A selection belongs to the strip, not the outgoing page. Keep it across
    // page teardown and start the ACK deadline only once it enters the socket.
    pub(super) fn flush_switch(&mut self, cx: &mut Context<Self>) -> bool {
        let Some(pending) = self
            .switching
            .as_ref()
            .filter(|pending| pending.timeout.is_none())
        else {
            return true;
        };
        if !self.local() || self.input.as_ref().is_none_or(|input| input.is_closed()) {
            self.switching = None;
            self.report_input_failure(cx);
            return false;
        }
        if self.state.is_none() {
            return true;
        }
        if self.busy()
            || self.input.as_ref().is_some_and(|input| input.is_full())
            || !self.backlog.is_empty()
        {
            self.schedule_input(cx);
            return true;
        }
        let command = serde_json::json!({"type":"switchTab","tab":pending.target});
        if !self.deliver(&command, 0, cx) {
            self.switching = None;
            return false;
        }
        let timeout = cx.background_executor().timer(SWITCH_TIMEOUT);
        if let Some(pending) = &mut self.switching {
            pending.timeout = Some(cx.spawn(async move |pane, cx| {
                timeout.await;
                // A coalesced state can omit the requested tab. Dropping
                // the sender reconnects the viewer with a fresh snapshot.
                let _ = pane.update(cx, |pane, cx| {
                    pane.backlog.cancel();
                    pane.input = None;
                    pane.switching = None;
                    pane.report_input_failure(cx);
                });
            }));
        }
        true
    }

    pub(super) fn accept(
        &mut self,
        state: BrowserState,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if state.session_id != self.ctx.session_id {
            return;
        }
        if state.real_chrome {
            // An attached Chrome owns its window size and rejects any viewport on reopen.
            self.viewport_bar = false;
            self.viewport = Default::default();
        }
        // An absent active ID falls back to the first tab in the strip and in the address bar.
        let current = self.tab();
        let next = Self::selected_tab(&state);
        let switched =
            self.state.is_none() || current.map(|tab| &tab.tab_id) != next.map(|tab| &tab.tab_id);
        let was_blank = !switched && self.blank();
        if switched {
            self.viewport.reset();
            self.change_page(window, cx);
        } else if current.map(|tab| &tab.url) != next.map(|tab| &tab.url) {
            self.surface.reset_cursor();
        }
        let confirmed = self.switching.as_ref().is_some_and(|switch| {
            if switch.closing {
                !state.tabs.iter().any(|tab| tab.tab_id == switch.target)
            } else {
                next.is_some_and(|tab| switch.target == tab.tab_id)
            }
        });
        self.state = Some(state);
        if confirmed {
            self.switching = self
                .switching
                .take()
                .and_then(|switch| switch.next)
                .filter(|id| self.tab().is_none_or(|tab| tab.tab_id != *id))
                .map(Switch::queued);
        }
        self.flush_switch(cx);
        // Enter hands focus to the page before Chrome publishes the destination.
        // A repeated blank snapshot must not reclaim focus or erase the submitted URL.
        if was_blank && self.blank() && self.focus.is_focused(window) {
            cx.notify();
            return;
        }
        if switched || !self.address.focus_handle(cx).is_focused(window) {
            let url = self.tab().map_or("", |tab| tab.url.as_str());
            let value = if url == "about:blank" { "" } else { url };
            // A new tab must not inherit the previous tab's marked text or undo history.
            if switched || self.address.read(cx).value() != value {
                self.address
                    .update(cx, |input, cx| input.set_value(value, window, cx));
            }
        }
        // The same tab may become blank after the old dock handed focus to the page.
        if self.inspector.is_none()
            && self.confirmation.is_none()
            && self.focus.is_focused(window)
            && self.blank()
            && self.tab().is_some()
            && !self.stop.loading()
            && self.local()
        {
            self.address.focus_handle(cx).focus(window);
        }
        cx.notify();
    }
}

async fn watch(
    ctx: &PaneContext,
    pane: &WeakEntity<Browser>,
    cx: &mut AsyncWindowContext,
    installing: bool,
    mut viewport: Option<BrowserViewport>,
) -> Result<Phase, String> {
    let hosted = ctx.shell.upgrade().is_some();
    if installing {
        let mut stream = ctx
            .service
            .install_browser(InstallBrowserRequest {})
            .await?;
        loop {
            let Some(progress) = stream.next().await? else {
                return Err(tt("connection.error.closed").into());
            };
            let done = progress.done;
            if pane
                .update(cx, |pane, cx| {
                    pane.phase = if done {
                        Phase::Opening
                    } else {
                        Phase::Installing(progress)
                    };
                    cx.notify();
                })
                .is_err()
            {
                return Ok(Phase::Stopped);
            }
            if done {
                break;
            }
        }
    }
    let available = ctx
        .service
        .get_browser_availability(GetBrowserAvailabilityRequest {})
        .await?;
    if !available
        .availability
        .as_ref()
        .is_some_and(|browser| browser.available)
    {
        return Ok(Phase::Unavailable(available.availability));
    }
    let current = |cx: &mut AsyncWindowContext| {
        pane.update(cx, |pane, cx| {
            let Some(owner) = ctx.session.as_ref() else {
                return false;
            };
            !pane.stop.loading()
                && pane.local()
                && pane.ctx.session_id == ctx.session_id
                && pane
                    .ctx
                    .session
                    .as_ref()
                    .is_some_and(|session| Arc::ptr_eq(session, owner))
                && ctx.shell.upgrade().map_or(!hosted, |host| {
                    let shell = host.read(cx);
                    shell.selected.as_ref() == Some(&ctx.session_id)
                        && shell
                            .active
                            .as_ref()
                            .is_some_and(|active| Arc::ptr_eq(active, owner))
                })
        })
        .unwrap_or(false)
    };
    // Only the initial viewer can resume a closed session, once its normal
    // retries have run out. Losing an established stream only renews its ticket.
    let mut can_resume = true;
    let mut attempt = 0;
    while current(cx) {
        match connect(ctx, pane, cx, &mut viewport).await {
            Ok(true) => return Ok(Phase::Stopped),
            Ok(false) => {
                can_resume = false;
                attempt = 0;
            }
            Err(ConnectError::Snapshot) => can_resume = false,
            Err(ConnectError::Request(error)) if retry_delay(attempt).is_none() => {
                return Err(error);
            }
            Err(ConnectError::NotOpen) if can_resume && retry_delay(attempt).is_none() => {
                if !current(cx) {
                    return Ok(Phase::Stopped);
                }
                let result = ctx
                    .service
                    .resume_browser_session(ctx.session_id.clone())
                    .await;
                if !current(cx) {
                    return Ok(Phase::Stopped);
                }
                result?;
                can_resume = false;
                attempt = 0;
                continue;
            }
            Err(_) => {}
        }
        let Some(delay) = retry_delay(attempt) else {
            return Err(tt("browser.status.disconnected").into());
        };
        let retry = pane
            .update_in(cx, |pane, window, cx| pane.begin_reconnect(window, cx))
            .unwrap_or(false);
        if !retry {
            return Ok(Phase::Stopped);
        }
        cx.background_executor().timer(delay).await;
        attempt += 1;
    }
    Ok(Phase::Stopped)
}

#[derive(Debug)]
enum ConnectError {
    NotOpen,
    Request(String),
    Snapshot,
}

// Only an explicit close ends the browser. A dropped transport may be reconnected.
async fn connect(
    ctx: &PaneContext,
    pane: &WeakEntity<Browser>,
    cx: &mut AsyncWindowContext,
    viewport: &mut Option<BrowserViewport>,
) -> Result<bool, ConnectError> {
    let response = ctx
        .service
        .open_session_browser(OpenBrowserRequest {
            session_id: ctx.session_id.clone(),
            viewport: *viewport,
            ..Default::default()
        })
        .await
        .map_err(ConnectError::Request)?
        .ok_or(ConnectError::NotOpen)?;
    // An unsuccessful open did not establish launch settings. Once the RPC
    // succeeds every subsequent dial renews just the single-use ticket.
    *viewport = None;
    let socket = ctx
        .service
        .socket(Host::Browser, response.ticket)
        .await
        .map_err(ConnectError::Request)?;
    if pane
        .update_in(cx, |pane, window, cx| {
            pane.switching = None;
            pane.backlog.cancel();
            pane.input = Some(socket.input);
            pane.recovered_input(cx);
            pane.phase = Phase::Watching;
            if let Some(state) = response.state {
                pane.accept(state, window, cx);
            }
            cx.notify();
        })
        .is_err()
    {
        return Ok(true);
    }
    let mut refresh = Refresh::default();
    while let Some(event) = refresh.next(ctx, &socket.output).await {
        match event {
            Incoming::Snapshot(result) => {
                // A title change queues a follow-up but need not delay the first
                // frame. Navigation invalidates the read even across A → B → A.
                if std::mem::take(&mut refresh.superseded)
                    || (refresh.read.is_some() && result.is_err())
                {
                    continue;
                }
                let Some(state) = result
                    .ok()
                    .and_then(|reply| reply.state)
                    .filter(|state| refresh.matches_snapshot(ctx, state))
                else {
                    // A read can race the tab change. Reuse the pending refresh or
                    // retry once, keeping the first matching frame until approval.
                    if refresh.read.is_some() {
                        continue;
                    }
                    if refresh.retried {
                        return Err(ConnectError::Snapshot);
                    }
                    refresh.retried = true;
                    refresh.invalidate(ctx);
                    continue;
                };
                if pane
                    .update_in(cx, |pane, window, cx| {
                        refresh.apply(state, pane, window, cx);
                    })
                    .is_err()
                {
                    return Ok(true);
                }
            }
            Incoming::Socket(Frame::Binary(bytes)) => {
                let Some(packet) = Packet::parse(bytes) else {
                    continue;
                };
                if pane
                    .update_in(cx, |pane, window, cx| {
                        if pane.target_surface(&packet.tab).is_some() {
                            pane.receive(packet, window, cx);
                        } else if let Some(target) = refresh.waiting(&packet.tab) {
                            target.frame = Some(packet);
                        }
                    })
                    .is_err()
                {
                    return Ok(true);
                }
            }
            Incoming::Socket(Frame::Text(text)) => {
                let Ok(message) = serde_json::from_str::<Value>(&text) else {
                    continue;
                };
                match message["type"].as_str() {
                    Some("closed") => return Ok(true),
                    Some("cursor") => {
                        let (Some(tab), Some(keyword)) =
                            (message["tab"].as_str(), message["cursor"].as_str())
                        else {
                            continue;
                        };
                        if pane
                            .update(cx, |pane, cx| {
                                if let Some(target) = refresh.waiting(tab) {
                                    target.cursor = Some(keyword.to_owned());
                                }
                                pane.update_cursor(tab, keyword, cx);
                            })
                            .is_err()
                        {
                            return Ok(true);
                        }
                    }
                    Some("error") => {
                        if pane
                            .update(cx, |pane, cx| {
                                pane.report_input_failure(cx);
                                pane.switching.is_some()
                            })
                            .unwrap_or(false)
                        {
                            return Ok(false);
                        }
                    }
                    Some("state") => {
                        match pane.update_in(cx, |pane, window, cx| {
                            refresh.announce(ctx, message, pane, window, cx)
                        }) {
                            Err(_) => return Ok(true),
                            Ok(false) => return Ok(false),
                            Ok(true) => {}
                        }
                    }
                    _ => {}
                }
            }
        }
    }
    Ok(false)
}

// A newly selected static page can send its only frame before the typed RPC reply.
#[derive(Default)]
struct Waiting {
    id: String,
    frame: Option<Packet>,
    cursor: Option<String>,
}

impl Waiting {
    fn select(&mut self, id: &str) {
        if self.id != id {
            *self = Self {
                id: id.to_owned(),
                ..Default::default()
            };
        }
    }

    fn flush(&mut self, pane: &mut Browser, window: &mut Window, cx: &mut Context<Browser>) {
        if let Some(packet) = self.frame.take() {
            pane.receive(packet, window, cx);
        }
        if let Some(cursor) = self.cursor.take() {
            pane.update_cursor(&self.id, &cursor, cx);
        }
    }
}

type Snapshot<'a> = Pin<Box<dyn Future<Output = Result<ListBrowserTabsResponse, String>> + 'a>>;

enum Incoming {
    Socket(Frame),
    Snapshot(Result<ListBrowserTabsResponse, String>),
}

// The connection owns the future. Dropping it cancels the reply on close or reconnect.
#[derive(Default)]
struct Refresh<'a> {
    read: Option<Snapshot<'a>>,
    again: bool,
    superseded: bool,
    retried: bool,
    announced: Value,
    queued_at_error: Option<usize>,
    page: Waiting,
    tools: Waiting,
    dock: Value,
}

impl<'a> Refresh<'a> {
    fn announce(
        &mut self,
        ctx: &'a PaneContext,
        mut message: Value,
        pane: &mut Browser,
        window: &mut Window,
        cx: &mut Context<Browser>,
    ) -> bool {
        let state = &message["state"];
        if !state.is_object()
            || state
                .get("sessionId")
                .is_some_and(|id| id.as_str() != Some(ctx.session_id.as_str()))
            || state.get("activeTabId").is_some_and(|id| !id.is_string())
            || state.get("tabs").is_some_and(|tabs| !tabs.is_array())
        {
            return true;
        }
        let previous = Self::address(&self.announced);
        let address = Self::address(state);
        let navigated = previous != address;
        if navigated {
            self.page.cursor = None;
            // The displayed cursor belongs to the old URL until the snapshot arrives.
            let id = Self::page_id(state);
            if let Some(url) = address
                && let Some(tab) = pane.tab().filter(|tab| tab.tab_id == id)
                && previous.unwrap_or(&tab.url) != url
            {
                pane.update_cursor(id, "default", cx);
            }
        }
        if self.read.is_some() {
            self.superseded |= navigated
                || Self::page_id(&self.announced) != Self::page_id(state)
                || ["running", "realChrome", "takenOver"]
                    .iter()
                    .any(|key| self.announced[*key] != state[*key]);
        }
        self.page.select(Self::page_id(state));
        self.tools
            .select(message["dock"]["id"].as_str().unwrap_or_default());
        self.dock = message["dock"].take();
        // Page commands target the server's active tab implicitly. From this
        // point onward, coordinates from the old surface are unsafe.
        if pane
            .state
            .as_ref()
            .is_some_and(|state| self.page.id.is_empty() || !self.matches_page(state))
        {
            // Reconnect to retire the viewer’s held keys and buttons. A synthetic
            // release would go to the new tab.
            if pane.pointer_captured() || pane.held_keys() > 0 || pane.backlog.pending_release(None)
            {
                return false;
            }
            pane.change_page(window, cx);
            pane.state = None;
            pane.phase = Phase::Opening;
            cx.notify();
        } else if let Some(tools) = &pane.inspector
            && tools.tab != self.tools.id
        {
            // Retiring the dock leaves the page and its pending releases live.
            if tools.surface.has_held_input() || pane.backlog.pending_release(Some(&tools.tab)) {
                return false;
            }
            pane.dock(&Value::Null, window, cx);
            cx.notify();
        }
        if self.read.is_none() || self.announced != message["state"] {
            self.announced = message["state"].take();
            self.retried = false;
            self.invalidate(ctx);
        }
        true
    }

    // Both state sources can omit an active ID. Only an absent ID permits
    // fallback: an explicit ID missing from the list is a racing snapshot.
    fn page_id(state: &Value) -> &str {
        state["activeTabId"]
            .as_str()
            .filter(|id| !id.is_empty())
            .or_else(|| state["tabs"][0]["tabId"].as_str())
            .unwrap_or_default()
    }

    fn matches_snapshot(&self, ctx: &PaneContext, state: &BrowserState) -> bool {
        state.session_id == ctx.session_id && self.matches_page(state)
    }

    fn matches_page(&self, state: &BrowserState) -> bool {
        let selected = Browser::selected_tab(state).map_or("", |tab| tab.tab_id.as_str());
        if self.page.id.is_empty() && state.active_tab_id.is_empty() {
            // Legacy notifications may omit both the ID and the entire tabs list.
            return true;
        }
        self.page.id == selected
            && (state.active_tab_id.is_empty() || state.active_tab_id == selected)
    }

    fn address(state: &Value) -> Option<&str> {
        let id = Self::page_id(state);
        state["tabs"]
            .as_array()?
            .iter()
            .find(|tab| tab["tabId"] == id)?["url"]
            .as_str()
    }

    fn invalidate(&mut self, ctx: &'a PaneContext) {
        self.again = self.read.is_some();
        if !self.again {
            self.read = Some(Box::pin(ctx.service.list_browser_tabs(
                ListBrowserTabsRequest {
                    session_id: ctx.session_id.clone(),
                },
            )));
        }
    }

    fn waiting(&mut self, tab: &str) -> Option<&mut Waiting> {
        if self.read.is_none() || tab.is_empty() {
            return None;
        }
        [&mut self.page, &mut self.tools]
            .into_iter()
            .find(|t| t.id == tab)
    }

    fn apply(
        &mut self,
        state: BrowserState,
        pane: &mut Browser,
        window: &mut Window,
        cx: &mut Context<Browser>,
    ) {
        pane.phase = Phase::Watching;
        pane.accept(state, window, cx);
        pane.dock(&self.dock, window, cx);
        self.page.flush(pane, window, cx);
        self.tools.flush(pane, window, cx);
        if self.read.is_none() {
            self.announced = Value::Null;
        }
    }

    async fn next(
        &mut self,
        ctx: &'a PaneContext,
        frames: &async_channel::Receiver<Frame>,
    ) -> Option<Incoming> {
        let mut input = pin!(frames.recv());
        poll_fn(|cx| {
            if !frames.is_closed()
                && let Some(read) = self.read.as_mut()
                && let Poll::Ready(result) = read.as_mut().poll(cx)
            {
                // An explicit close already queued by the socket takes precedence
                // over an RPC failure racing browser shutdown.
                let failed = result.is_err()
                    || (self.retried
                        && !result.as_ref().is_ok_and(|reply| {
                            reply
                                .state
                                .as_ref()
                                .is_some_and(|state| self.matches_snapshot(ctx, state))
                        }));
                if failed && !self.again {
                    let remaining = self.queued_at_error.get_or_insert_with(|| frames.len());
                    if *remaining > 0
                        && let Ok(frame) = frames.try_recv()
                    {
                        *remaining -= 1;
                        self.read = Some(Box::pin(std::future::ready(result)));
                        return Poll::Ready(Some(Incoming::Socket(frame)));
                    }
                }
                self.queued_at_error = None;
                self.read = None;
                if self.again {
                    self.invalidate(ctx);
                }
                return Poll::Ready(Some(Incoming::Snapshot(result)));
            }
            input
                .as_mut()
                .poll(cx)
                .map(|frame| frame.ok().map(Incoming::Socket))
        })
        .await
    }
}
