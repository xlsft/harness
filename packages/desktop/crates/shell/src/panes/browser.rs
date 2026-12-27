//! Session browser. The selected session owns the process, this pane owns one viewer.

mod inspector;
mod live;
mod navigation;
mod preview;
mod surface;
mod viewport;
mod wheel;

use gpui::{AnyView, App, Context, Entity, FocusHandle, Render, Task, Window, div, prelude::*, px};
use harness_actions::socket::Frame;
use harness_input::{Confirmation, Placeholder, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, pane, row};
use harness_wire::harness::agent::v1::{
    BrowserAvailability, BrowserState, BrowserTab, ClearBrowserDataRequest,
    ClearBrowserDataResponse, CloseBrowserRequest, CloseBrowserResponse, InstallBrowserResponse,
    RecordBrowserRequest, RecordBrowserResponse,
};

use super::{PaneContext, resource::Resource};
use preview::Preview;
use surface::Surface;

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Browser>| {
        let address = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("browser.address.placeholder")),
                window,
                cx,
            )
            .regular()
            .filled()
            .leading_icon("globe")
        });
        cx.on_release_in(window, |pane, window, cx| {
            pane.clear_surfaces(Some(window), cx)
        })
        .detach();
        let mut browser = Browser {
            _input_visibility: Browser::observe_input(&ctx, window, cx),
            ctx,
            address,
            focus: cx.focus_handle().tab_stop(true),
            settings_focus: None,
            preview: None,
            reader: None,
            input: None,
            backlog: wheel::Backlog::default(),
            switching: None,
            state: None,
            tabs: pane::TabMenu::default().with_duplicate(),
            stage: {
                let pane = cx.weak_entity();
                cx.new(|_| surface::Stage(pane))
            },
            strip: navigation::Strip::new(cx),
            surface: Surface::default(),
            inspector: None,
            viewport: viewport::Viewport::default(),
            viewport_bar: false,
            phase: Phase::Opening,
            notice: None,
            stop: Resource::default(),
            clear: Resource::default(),
            recording: Resource::default(),
            confirmation: None,
        };
        if browser.local() {
            browser.preview = Some(Preview::new(browser.ctx.clone(), cx));
            browser.start(window, cx);
        }
        browser
    })
    .into()
}

enum Phase {
    Opening,
    Unavailable(Option<BrowserAvailability>),
    Installing(InstallBrowserResponse),
    Watching,
    Reconnecting,
    Failed(String),
    Stopped,
}

impl Phase {
    fn download_version(&self) -> Option<&str> {
        match self {
            Self::Unavailable(Some(info)) if info.downloadable && !info.available => {
                Some(&info.download_version)
            }
            _ => None,
        }
    }
}

struct Browser {
    ctx: PaneContext,
    address: Entity<TextInput>,
    focus: FocusHandle,
    settings_focus: Option<gpui::WeakFocusHandle>,
    preview: Option<Entity<Preview>>,
    reader: Option<Task<()>>,
    input: Option<async_channel::Sender<Frame>>,
    backlog: wheel::Backlog,
    _input_visibility: Vec<gpui::Subscription>,
    state: Option<BrowserState>,
    switching: Option<live::Switch>,
    tabs: pane::TabMenu<String>,
    stage: Entity<surface::Stage>,
    strip: Entity<navigation::Strip>,
    surface: Surface,
    inspector: Option<inspector::Inspector>,
    viewport: viewport::Viewport,
    viewport_bar: bool,
    phase: Phase,
    notice: Option<&'static str>,
    stop: Resource<CloseBrowserResponse>,
    clear: Resource<ClearBrowserDataResponse>,
    recording: Resource<RecordBrowserResponse>,
    confirmation: Option<Confirmation>,
}

impl Browser {
    fn host_visibility(&self, window: &Window, cx: &Context<Self>) -> Option<bool> {
        let shell = self.ctx.shell.upgrade()?;
        Some(
            shell
                .read(cx)
                .pane_visible(super::Pane::Browser, cx.entity_id(), window),
        )
    }

    fn guard_input<T>(&mut self, _: &T, window: &mut Window, cx: &mut Context<Self>) {
        if self.host_visibility(window, cx) == Some(false) {
            cx.stop_propagation();
        }
    }

    fn local(&self) -> bool {
        self.ctx
            .local_info(|info| info.acp.is_none())
            .unwrap_or(false)
    }

    fn tab(&self) -> Option<&BrowserTab> {
        Self::selected_tab(self.state.as_ref()?)
    }

    fn selected_tab(state: &BrowserState) -> Option<&BrowserTab> {
        state
            .tabs
            .iter()
            .find(|tab| tab.tab_id == state.active_tab_id)
            .or_else(|| state.tabs.first())
    }

    fn blank(&self) -> bool {
        self.tab()
            .is_none_or(|tab| matches!(tab.url.as_str(), "" | "about:blank"))
    }

    fn busy(&self) -> bool {
        self.stop.loading() || self.clear.loading()
    }

    // Capturing the first frame and encoding a GIF must leave page input responsive.
    fn recording_target(&self) -> Option<bool> {
        self.state
            .as_ref()
            .filter(|_| !self.busy() && !self.recording.loading())
            .map(|state| !state.recording)
    }

    fn record(&mut self, cx: &mut Context<Self>) {
        let Some(on) = self.recording_target().filter(|_| self.local()) else {
            return;
        };
        let request = RecordBrowserRequest {
            session_id: self.ctx.session_id.clone(),
            on,
        };
        let service = self.ctx.service.clone();
        self.recording
            .load(cx, |this| &mut this.recording, async move {
                service.record_browser(request).await
            });
    }

    fn stop(&mut self, cx: &mut Context<Self>) {
        if self.busy() || !self.local() {
            return;
        }
        let ctx = self.ctx.clone();
        self.stop.load_then(
            cx,
            |this| &mut this.stop,
            async move {
                ctx.service
                    .close_browser(CloseBrowserRequest {
                        session_id: ctx.session_id,
                    })
                    .await
            },
            |this, cx| {
                this.recording.clear();
                this.clear_surfaces(None, cx);
                this.reader = None;
                this.input = None;
                this.state = None;
                this.tabs = pane::TabMenu::default().with_duplicate();
                this.confirmation = None;
                this.phase = Phase::Stopped;
                this.ctx
                    .close_pane(super::Pane::Browser, cx.entity_id(), cx);
            },
        );
    }

    fn clear(&mut self, cx: &mut Context<Self>) {
        if self.busy()
            || !self.local()
            || self.state.as_ref().is_none_or(|state| state.real_chrome)
            || self
                .confirmation
                .as_ref()
                .is_none_or(|confirmation| !confirmation.valid(cx))
        {
            return;
        }
        let ctx = self.ctx.clone();
        self.clear.load_then(
            cx,
            |this| &mut this.clear,
            async move {
                ctx.service
                    .clear_browser_data(ClearBrowserDataRequest {
                        session_id: ctx.session_id,
                    })
                    .await
            },
            |this, _| {
                this.confirmation = None;
                this.notice = Some(tt("browser.data.cleared"));
            },
        );
    }

    fn status_error(&self) -> Option<&str> {
        match &self.phase {
            Phase::Failed(error) => Some(error.as_str()),
            _ => self
                .stop
                .error()
                .or(self.clear.error())
                .or(self.recording.error()),
        }
    }

    fn status_bar(&self, cx: &Context<Self>) -> Option<gpui::Stateful<gpui::Div>> {
        if let Some(error) = self.status_error() {
            return Some(
                pane::notice("browser-error", pane::Notice::Error, error.to_owned())
                    .debug_selector(|| "browser-error".into())
                    .child(
                        button("browser-retry", tt("common.action.tryAgain"))
                            .size(11.)
                            .hit_size(21.6)
                            .disabled(self.busy())
                            .on_click(cx.listener(|this, _, window, cx| {
                                if this.stop.error().is_some()
                                    && !matches!(this.phase, Phase::Failed(_))
                                {
                                    this.stop(cx);
                                } else {
                                    this.start(window, cx);
                                }
                            })),
                    ),
            );
        }
        if matches!(self.phase, Phase::Reconnecting) {
            return Some(
                pane::notice(
                    "browser-reconnect",
                    pane::Notice::Warning,
                    tt("browser.connection.reconnecting"),
                )
                .debug_selector(|| "browser-reconnect".into()),
            );
        }
        self.notice
            .map(|text| pane::notice("browser-notice", pane::Notice::Info, text))
    }
}

impl Render for Browser {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        // A popup can restore stale focus under a host modal. GPUI dispatches
        // bound edit and submit actions before the raw keyboard event.
        let frame = pane::frame()
            .capture_action(cx.listener(Self::guard_input::<harness_input::Edit>))
            .capture_action(cx.listener(Self::guard_input::<harness_input::Key>))
            .capture_key_down(cx.listener(|this, event: &gpui::KeyDownEvent, window, cx| {
                if this.host_visibility(window, cx) == Some(false) {
                    cx.stop_propagation();
                    return;
                }
                if this.captures_inspector_shortcut(&event.keystroke, window, cx) {
                    cx.stop_propagation();
                    if !event.is_held {
                        this.inspect(window, cx);
                    }
                }
            }))
            .capture_key_up(cx.listener(|this, event: &gpui::KeyUpEvent, window, cx| {
                if this.captures_inspector_shortcut(&event.keystroke, window, cx) {
                    cx.stop_propagation();
                }
            }));
        let frame = frame.when(!self.local() || self.confirmation.is_some(), |frame| {
            frame.child(self.ctx.workspace_header(
                super::Pane::Browser,
                pane::workspace_header(None),
                cx,
            ))
        });
        if !self.local() {
            return frame.child(pane::empty("globe", tt("browser.session.unavailable"), ""));
        }
        let frame = frame
            .when(self.confirmation.is_none(), |frame| {
                frame.child(self.navigation(cx))
            })
            .children(self.preview.clone())
            .when_some(
                self.state
                    .as_ref()
                    .filter(|state| !state.recording && !state.last_recording.is_empty()),
                |frame, state| {
                    frame.child(
                        div()
                            .debug_selector(|| "browser-record-saved".into())
                            .flex_none()
                            .min_w_0()
                            .border_b_1()
                            .border_color(theme.line)
                            .px(px(12.))
                            .py(px(4.))
                            .truncate()
                            .text_size(px(12.))
                            .line_height(px(18.))
                            .text_color(theme.muted)
                            .child(format_tt("browser.record.saved", &[&state.last_recording])),
                    )
                },
            )
            .when(self.viewport_bar && self.confirmation.is_none(), |frame| {
                frame.child(self.viewport_controls(cx))
            })
            .children(self.status_bar(cx))
            .when(
                self.state.as_ref().is_some_and(|state| state.real_chrome),
                |frame| {
                    frame.child(
                        div()
                            .px(px(12.))
                            .py(px(6.))
                            .text_color(theme.warn)
                            .child(tt("browser.profile.personalHint")),
                    )
                },
            );
        if let Some(confirmation) = &self.confirmation {
            return frame.child(
                column()
                    .p_3()
                    .gap_2()
                    .child(tt("browser.action.clearData"))
                    .child(confirmation.field())
                    .child(
                        row()
                            .gap_2()
                            .child(
                                button("cancel-clear", tt("common.action.cancel"))
                                    .disabled(self.busy())
                                    .on_click(cx.listener(|this, _, _, cx| {
                                        this.confirmation = None;
                                        this.clear.clear();
                                        cx.notify();
                                    })),
                            )
                            .child(
                                button("confirm-clear", tt("browser.action.clearData"))
                                    .color(theme.bad)
                                    .disabled(self.busy() || !confirmation.valid(cx))
                                    .on_click(cx.listener(|this, _, _, cx| this.clear(cx))),
                            ),
                    ),
            );
        }
        match &self.phase {
            Phase::Opening | Phase::Reconnecting | Phase::Watching if self.state.is_none() => frame
                .when(self.status_error().is_none(), |frame| {
                    frame.child(pane::opening())
                }),
            Phase::Opening | Phase::Reconnecting => frame,
            Phase::Unavailable(_) | Phase::Installing(_) => {
                let card = pane::empty(
                    "globe",
                    tt("browser.install.missing"),
                    tt("browser.install.supported"),
                )
                .debug_selector(|| "browser-install-card".into());
                let card = match &self.phase {
                    Phase::Installing(progress) => {
                        let percent = harness_ui::download_percent(
                            progress.downloaded_bytes,
                            progress.total_bytes,
                        )
                        .unwrap_or(0);
                        card.child(
                            harness_ui::download_progress(percent)
                                .mt(px(4.))
                                .debug_selector(|| "browser-install-progress".into()),
                        )
                    }
                    _ => card.when_some(self.phase.download_version(), |card, version| {
                        card.child(
                            button(
                                "download-browser",
                                format_tt("browser.install.download", &[&version]),
                            )
                            .primary()
                            .on_click(cx.listener(|this, _, window, cx| this.install(window, cx))),
                        )
                    }),
                };
                frame.child(card)
            }
            Phase::Failed(_) => frame,
            Phase::Stopped => frame.child(
                pane::empty("globe", tt("browser.status.disconnected"), "").child(
                    button("open-browser", tt("common.action.openBrowser"))
                        .on_click(cx.listener(|this, _, window, cx| this.start(window, cx))),
                ),
            ),
            Phase::Watching if self.inspector.is_none() && self.blank() => {
                frame.child(self.viewport(
                    pane::empty(
                        "globe",
                        tt("browser.empty.title"),
                        tt("browser.empty.description"),
                    ),
                    cx,
                ))
            }
            Phase::Watching => frame.child(self.stage.clone()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn installation_requires_an_available_download_and_cannot_reenter() {
        let mut info = BrowserAvailability {
            download_version: "145".into(),
            ..Default::default()
        };
        assert!(Phase::Unavailable(None).download_version().is_none());
        assert!(
            Phase::Unavailable(Some(info.clone()))
                .download_version()
                .is_none()
        );
        info.downloadable = true;
        assert_eq!(
            Phase::Unavailable(Some(info.clone())).download_version(),
            Some("145")
        );
        info.available = true;
        assert!(Phase::Unavailable(Some(info)).download_version().is_none());
        assert!(
            Phase::Installing(Default::default())
                .download_version()
                .is_none()
        );
    }
}
