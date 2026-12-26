//! Session browser. The selected session owns the process, this pane owns one viewer.

mod live;
mod navigation;
mod preview;
mod surface;
mod viewport;

use gpui::{AnyView, App, Context, Entity, FocusHandle, Render, Task, Window, div, prelude::*, px};
use harness_actions::socket::Frame;
use harness_input::{Confirmation, Placeholder, Submit, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, button, column, pane, row};
use harness_wire::harness::agent::v1::{
    BrowserState, BrowserTab, ClearBrowserDataRequest, ClearBrowserDataResponse,
    CloseBrowserRequest, CloseBrowserResponse,
};
use serde_json::json;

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
        });
        cx.subscribe_in(&address, window, |pane, field, _: &Submit, window, cx| {
            let url = navigation::destination(field.read(cx).value());
            if !url.is_empty() && pane.send(json!({"type":"navigate","url":url}), cx) {
                pane.focus.focus(window);
            }
        })
        .detach();
        cx.on_release_in(window, |pane, window, cx| {
            pane.surface.clear(Some(window), cx)
        })
        .detach();
        let mut browser = Browser {
            ctx,
            address,
            focus: cx.focus_handle().tab_stop(true),
            preview: None,
            reader: None,
            input: None,
            state: None,
            surface: Surface::default(),
            viewport: viewport::Viewport::default(),
            phase: Phase::Opening,
            notice: None,
            stop: Resource::default(),
            clear: Resource::default(),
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
    Unavailable,
    Watching,
    Reconnecting,
    Failed(String),
    Stopped,
}

struct Browser {
    ctx: PaneContext,
    address: Entity<TextInput>,
    focus: FocusHandle,
    preview: Option<Entity<Preview>>,
    reader: Option<Task<()>>,
    input: Option<async_channel::Sender<Frame>>,
    state: Option<BrowserState>,
    surface: Surface,
    viewport: viewport::Viewport,
    phase: Phase,
    notice: Option<&'static str>,
    stop: Resource<CloseBrowserResponse>,
    clear: Resource<ClearBrowserDataResponse>,
    confirmation: Option<Confirmation>,
}

impl Browser {
    fn local(&self) -> bool {
        self.ctx
            .session
            .as_ref()
            .and_then(|session| session.read().ok())
            .is_some_and(|session| {
                session.info().is_some_and(|info| {
                    !info.remote
                        && info.acp.is_none()
                        && !info.id.is_empty()
                        && info.id == self.ctx.session_id
                })
            })
    }

    fn tab(&self) -> Option<&BrowserTab> {
        let state = self.state.as_ref()?;
        state
            .tabs
            .iter()
            .find(|tab| tab.tab_id == state.active_tab_id)
            .or_else(|| state.tabs.first())
    }

    fn busy(&self) -> bool {
        self.stop.loading() || self.clear.loading()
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
                this.surface.clear(None, cx);
                this.reader = None;
                this.input = None;
                this.state = None;
                this.confirmation = None;
                this.phase = Phase::Stopped;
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
}

impl Render for Browser {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let frame = pane::frame(theme);
        if !self.local() {
            return frame.child(pane::empty(
                "globe",
                tt("browser.session.unavailable"),
                "",
                theme,
            ));
        }
        let frame = frame
            .when(
                self.state.is_some() && self.confirmation.is_none(),
                |frame| frame.child(self.navigation(theme, cx)),
            )
            .children(self.preview.clone())
            .when_some(
                self.stop.error().or(self.clear.error()).or(self.notice),
                |frame, text| {
                    frame.child(
                        div()
                            .px(px(12.))
                            .py(px(6.))
                            .text_color(theme.muted)
                            .child(text.to_owned()),
                    )
                },
            )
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
                    .child(confirmation.field(theme))
                    .child(
                        row()
                            .gap_2()
                            .child(
                                button("cancel-clear", tt("common.action.cancel"), theme)
                                    .disabled(self.busy())
                                    .on_click(cx.listener(|this, _, _, cx| {
                                        this.confirmation = None;
                                        this.clear.clear();
                                        cx.notify();
                                    })),
                            )
                            .child(
                                button("confirm-clear", tt("browser.action.clearData"), theme)
                                    .color(theme.bad)
                                    .disabled(self.busy() || !confirmation.valid(cx))
                                    .on_click(cx.listener(|this, _, _, cx| this.clear(cx))),
                            ),
                    ),
            );
        }
        match &self.phase {
            Phase::Opening => frame.child(pane::loading(theme)),
            Phase::Reconnecting => frame.child(pane::empty(
                "globe",
                tt("browser.connection.reconnecting"),
                "",
                theme,
            )),
            Phase::Unavailable => frame.child(
                pane::empty(
                    "globe",
                    tt("browser.install.missing"),
                    tt("browser.install.supported"),
                    theme,
                )
                .child(
                    button("check-browser", tt("common.action.retry"), theme)
                        .on_click(cx.listener(|this, _, window, cx| this.start(window, cx))),
                ),
            ),
            Phase::Failed(error) => frame.child(pane::retry(
                error.clone(),
                theme,
                cx.listener(|this, _, window, cx| this.start(window, cx)),
            )),
            Phase::Stopped => frame.child(
                pane::empty("globe", tt("browser.status.disconnected"), "", theme).child(
                    button("open-browser", tt("common.action.openBrowser"), theme)
                        .on_click(cx.listener(|this, _, window, cx| this.start(window, cx))),
                ),
            ),
            Phase::Watching
                if self
                    .tab()
                    .is_none_or(|tab| matches!(tab.url.as_str(), "" | "about:blank")) =>
            {
                frame.child(self.viewport(
                    pane::empty(
                        "globe",
                        tt("browser.empty.title"),
                        tt("browser.empty.description"),
                        theme,
                    ),
                    cx,
                ))
            }
            Phase::Watching => frame.child(self.viewport(self.stage(theme, cx), cx)),
        }
    }
}
