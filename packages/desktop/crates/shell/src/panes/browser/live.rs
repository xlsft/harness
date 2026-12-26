//! A socket ticket is consumed once. A reconnect always acquires a fresh one.

use super::{Browser, PaneContext, Phase, surface::Picture};
use gpui::{AsyncWindowContext, Context, Focusable, Timer, WeakEntity, Window, prelude::*};
use harness_actions::socket::{Frame, Host, retry_delay};
use harness_locales::tt;
use harness_wire::harness::agent::v1::{
    BrowserState, GetBrowserAvailabilityRequest, InstallBrowserRequest, ListBrowserTabsRequest,
    OpenBrowserRequest,
};
use serde_json::Value;

impl Browser {
    pub(super) fn start(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.run(Phase::Opening, window, cx);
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
        self.input = None;
        self.state = None;
        self.stop.clear();
        self.clear.clear();
        self.recording.clear();
        self.confirmation = None;
        self.notice = None;
        self.clear_surfaces(Some(window), cx);
        let installing = matches!(phase, Phase::Installing(_));
        self.phase = phase;
        let ctx = self.ctx.clone();
        self.reader = Some(cx.spawn_in(window, async move |pane, cx| {
            let phase = match watch(&ctx, &pane, cx, installing).await {
                Ok(phase) => phase,
                Err(error) => Phase::Failed(error),
            };
            let _ = pane.update_in(cx, |pane, window, cx| {
                pane.phase = phase;
                pane.input = None;
                pane.confirmation = None;
                pane.state = None;
                pane.clear_surfaces(Some(window), cx);
                cx.notify();
            });
        }));
        cx.notify();
    }

    pub(super) fn send(&mut self, command: Value, cx: &mut Context<Self>) -> bool {
        let Some(input) = self.input.as_ref() else {
            return false;
        };
        if self.busy() || !self.local() {
            return false;
        }
        if input.try_send(Frame::Text(command.to_string())).is_err() {
            if command["event"] != "move" {
                self.notice = Some(tt("browser.connection.updateFailed"));
                cx.notify();
            }
            return false;
        }
        true
    }

    fn accept(&mut self, state: BrowserState, window: &mut Window, cx: &mut Context<Self>) {
        if state.session_id != self.ctx.session_id {
            return;
        }
        let switched = self
            .state
            .as_ref()
            .is_none_or(|current| current.active_tab_id != state.active_tab_id);
        if switched {
            self.viewport.reset();
            self.clear_surfaces(Some(window), cx);
        }
        self.state = Some(state);
        if switched || !self.address.focus_handle(cx).is_focused(window) {
            let url = self.tab().map_or("", |tab| tab.url.as_str());
            let value = if url == "about:blank" { "" } else { url };
            if self.address.read(cx).value() != value {
                self.address
                    .update(cx, |input, cx| input.set_value(value, window, cx));
            }
        }
        cx.notify();
    }
}

async fn watch(
    ctx: &PaneContext,
    pane: &WeakEntity<Browser>,
    cx: &mut AsyncWindowContext,
    installing: bool,
) -> Result<Phase, String> {
    if installing {
        let mut stream = ctx
            .service
            .install_browser(InstallBrowserRequest {})
            .await?;
        loop {
            let Some(progress) = stream.next().await? else {
                return Err(tt("connection.error.closed").into());
            };
            if progress.done {
                break;
            }
            if pane
                .update(cx, |pane, cx| {
                    pane.phase = Phase::Installing(progress);
                    cx.notify();
                })
                .is_err()
            {
                return Ok(Phase::Stopped);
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
    let mut attempt = 0;
    loop {
        match connect(ctx, pane, cx).await {
            Ok(true) => return Ok(Phase::Stopped),
            Ok(false) => attempt = 0,
            Err(error) if attempt == 0 || retry_delay(attempt).is_none() => return Err(error),
            Err(_) => {}
        }
        let Some(delay) = retry_delay(attempt) else {
            return Err(tt("browser.status.disconnected").into());
        };
        let retry = pane
            .update_in(cx, |pane, window, cx| {
                pane.input = None;
                pane.confirmation = None;
                pane.state = None;
                pane.phase = Phase::Reconnecting;
                pane.clear_surfaces(Some(window), cx);
                cx.notify();
                pane.local() && !pane.stop.loading()
            })
            .unwrap_or(false);
        if !retry {
            return Ok(Phase::Stopped);
        }
        Timer::after(delay).await;
        attempt += 1;
    }
}

// Only an explicit close ends the browser. A dropped transport may be reconnected.
async fn connect(
    ctx: &PaneContext,
    pane: &WeakEntity<Browser>,
    cx: &mut AsyncWindowContext,
) -> Result<bool, String> {
    let response = ctx
        .service
        .open_browser(OpenBrowserRequest {
            session_id: ctx.session_id.clone(),
            ..Default::default()
        })
        .await?;
    let socket = ctx.service.socket(Host::Browser, response.ticket).await?;
    if pane
        .update_in(cx, |pane, window, cx| {
            pane.input = Some(socket.input);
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
    while let Ok(frame) = socket.output.recv().await {
        match frame {
            Frame::Binary(bytes) => {
                let picture = cx
                    .background_spawn(async move { Picture::decode(&bytes) })
                    .await;
                if let Some(picture) = picture {
                    let _ = pane.update_in(cx, |pane, window, cx| {
                        if let Some(inspector) = pane
                            .inspector
                            .as_mut()
                            .filter(|inspector| inspector.tab == picture.tab)
                        {
                            inspector.surface.replace(picture, window, cx);
                            cx.notify();
                        } else if pane.tab().is_some_and(|tab| tab.tab_id == picture.tab) {
                            pane.surface.replace(picture, window, cx);
                            cx.notify();
                        }
                    });
                }
            }
            Frame::Text(text) => {
                let Ok(message) = serde_json::from_str::<Value>(&text) else {
                    continue;
                };
                match message["type"].as_str() {
                    Some("closed") => return Ok(true),
                    Some("error") => {
                        let _ = pane.update(cx, |pane, cx| {
                            pane.notice = Some(tt("browser.connection.updateFailed"));
                            cx.notify();
                        });
                    }
                    Some("state") => {
                        // Keep the generated protobuf as the sole tab model. The socket invalidates it.
                        let snapshot = ctx
                            .service
                            .list_browser_tabs(ListBrowserTabsRequest {
                                session_id: ctx.session_id.clone(),
                            })
                            .await?;
                        if let Some(state) = snapshot.state {
                            let _ = pane.update_in(cx, |pane, window, cx| {
                                let current = message["state"]["activeTabId"].as_str()
                                    == Some(state.active_tab_id.as_str());
                                pane.accept(state, window, cx);
                                if current {
                                    pane.dock(&message["dock"], window, cx);
                                }
                            });
                        }
                    }
                    _ => {}
                }
            }
        }
    }
    Ok(false)
}
