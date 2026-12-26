//! Interactive session terminals. Detaching the view leaves the sidecar process alive.
mod input;
mod screen;
mod stream;

use super::{PaneContext, resource::Resource};
use gpui::{
    AnyView, App, Context, Div, FocusHandle, KeyDownEvent, MouseButton, PromptButton, PromptLevel,
    ScrollWheelEvent, Window, div, font, prelude::*, px,
};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, copy_button, icon, icon_button, mono, pane, row};
use harness_wire::harness::agent::v1::{
    CreateTerminalRequest, CreateTerminalResponse, KillTerminalRequest, ListTerminalsRequest,
    ListTerminalsResponse,
};
use screen::{FONT_SIZE, LINE_HEIGHT};
use stream::Tab;

struct Terminal {
    ctx: PaneContext,
    remote: Option<String>,
    tabs: Vec<Tab>,
    selected: usize,
    focus: FocusHandle,
    listing: Resource<ListTerminalsResponse>,
    creating: Resource<CreateTerminalResponse>,
    closing: Resource<()>,
    confirming: bool,
}

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    let remote = ctx.session.as_ref().and_then(|session| {
        let state = session.read().ok()?;
        let info = state.info()?;
        info.remote.then(|| info.device_name.clone())
    });
    cx.new(|cx| {
        let mut pane = Terminal {
            ctx,
            remote,
            tabs: Vec::new(),
            selected: 0,
            focus: cx.focus_handle(),
            listing: Resource::default(),
            creating: Resource::default(),
            closing: Resource::default(),
            confirming: false,
        };
        if pane.remote.is_none() && !pane.ctx.session_id.is_empty() {
            pane.focus.focus(window);
            pane.load(cx);
        }
        pane
    })
    .into()
}

impl Terminal {
    fn find(&mut self, id: &str) -> Option<&mut Tab> {
        self.tabs.iter_mut().find(|tab| tab.info.terminal_id == id)
    }

    fn busy(&self) -> bool {
        self.listing.loading()
            || self.creating.loading()
            || self.closing.loading()
            || self.confirming
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        let request = ListTerminalsRequest {
            session_id: self.ctx.session_id.clone(),
        };
        self.listing.load_then(
            cx,
            |pane| &mut pane.listing,
            async move { service.list_terminals(request).await },
            |pane, cx| {
                let Some(list) = pane.listing.take() else {
                    return;
                };
                for info in list.terminals {
                    if info.session_id != pane.ctx.session_id || info.terminal_id.is_empty() {
                        continue;
                    }
                    let mut tab = Tab::new(info);
                    tab.attach(pane.ctx.service.clone(), None, cx);
                    pane.tabs.push(tab);
                }
                let target = pane.ctx.section.take().unwrap_or_default();
                pane.selected = pane
                    .tabs
                    .iter()
                    .position(|t| t.info.terminal_id == target)
                    .unwrap_or_else(|| pane.tabs.len().saturating_sub(1));
                if std::path::Path::new(&target).is_absolute() {
                    pane.create(target, None, cx);
                } else if pane.tabs.is_empty() && target.is_empty() {
                    pane.create(String::new(), None, cx);
                }
            },
        );
    }

    fn create(&mut self, cwd: String, replace: Option<String>, cx: &mut Context<Self>) {
        if self.busy() || self.remote.is_some() || self.ctx.session_id.is_empty() {
            return;
        }
        let service = self.ctx.service.clone();
        let request = CreateTerminalRequest {
            session_id: self.ctx.session_id.clone(),
            cwd,
            ..Default::default()
        };
        let selected = self
            .tabs
            .get(self.selected)
            .map(|tab| tab.info.terminal_id.clone());
        self.creating.load_then(
            cx,
            |pane| &mut pane.creating,
            async move {
                let session_id = request.session_id.clone();
                let response = service.create_terminal(request).await?;
                if !response.terminal.as_ref().is_some_and(|info| {
                    !info.terminal_id.is_empty() && info.session_id == session_id
                }) {
                    return Err(tt("That terminal tab has ended").into());
                }
                Ok(response)
            },
            move |pane, cx| {
                let Some(CreateTerminalResponse {
                    terminal: Some(info),
                    ticket,
                }) = pane.creating.take()
                else {
                    return;
                };
                let mut tab = Tab::new(info);
                tab.attach(pane.ctx.service.clone(), Some(ticket), cx);
                if pane
                    .tabs
                    .get(pane.selected)
                    .map(|tab| &tab.info.terminal_id)
                    == selected.as_ref()
                {
                    pane.selected = pane.tabs.len();
                }
                pane.tabs.push(tab);
                if let Some(id) = replace {
                    pane.kill(id, cx);
                }
            },
        );
    }

    fn close(&mut self, index: usize, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        let Some(tab) = self.tabs.get(index) else {
            return;
        };
        let id = tab.info.terminal_id.clone();
        if !tab.info.running {
            self.kill(id, cx);
            return;
        }
        self.confirming = true;
        cx.notify();
        let prompt = window.prompt(
            PromptLevel::Warning,
            tt("Kill this process?"),
            Some(&tab.info.title),
            &[
                PromptButton::cancel(tt("Cancel")),
                PromptButton::new(tt("Kill process")),
            ],
            cx,
        );
        cx.spawn(async move |owner, cx| {
            let result = prompt.await;
            let _ = owner.update(cx, |pane, cx| {
                pane.confirming = false;
                if matches!(result, Ok(1)) {
                    pane.kill(id, cx);
                }
                cx.notify();
            });
        })
        .detach();
    }

    fn kill(&mut self, id: String, cx: &mut Context<Self>) {
        if self.busy() || self.find(&id).is_none() {
            return;
        }
        let service = self.ctx.service.clone();
        let request = KillTerminalRequest {
            terminal_id: id.clone(),
        };
        self.closing.load_then(
            cx,
            |pane| &mut pane.closing,
            async move { service.kill_terminal(request).await.map(|_| ()) },
            move |pane, _| {
                if let Some(index) = pane.tabs.iter().position(|t| t.info.terminal_id == id) {
                    pane.tabs.remove(index);
                    if index <= pane.selected {
                        pane.selected = pane.selected.saturating_sub(1);
                    }
                }
            },
        );
    }

    fn paste(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(tab) = self.tabs.get_mut(self.selected) else {
            return;
        };
        let Some(text) = cx.read_from_clipboard().and_then(|item| item.text()) else {
            return;
        };
        self.focus.focus(window);
        if let Some(data) = input::paste(&text, tab.parser.screen().bracketed_paste()) {
            tab.write(data);
        } else {
            tab.notice =
                Some(tt("Paste a single line without control characters in this terminal.").into());
        }
        cx.notify();
    }

    fn key(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let key = &event.keystroke;
        if key.key == "v"
            && (key.modifiers.platform || (key.modifiers.control && key.modifiers.shift))
        {
            self.paste(window, cx);
        } else if let Some(tab) = self.tabs.get_mut(self.selected)
            && let Some(data) = input::encode(key, tab.parser.screen().application_cursor())
        {
            tab.write(data);
            cx.notify();
        } else {
            return;
        }
        cx.stop_propagation();
    }

    fn viewport(
        &self,
        tab: &Tab,
        theme: Theme,
        window: &Window,
        cx: &Context<Self>,
    ) -> impl IntoElement {
        let family = mono(cx);
        let system = cx.text_system();
        let width = system
            .ch_advance(system.resolve_font(&font(family)), px(FONT_SIZE))
            .unwrap_or(px(FONT_SIZE * 0.6));
        let screen = tab.parser.screen();
        let cursor = tab.info.running && self.focus.is_focused(window);
        let pane = cx.weak_entity();
        let id = tab.info.terminal_id.clone();
        div()
            .on_children_prepainted(move |bounds, _, cx| {
                let Some(rect) = bounds.first() else {
                    return;
                };
                let rows = (f32::from(rect.size.height) / LINE_HEIGHT) as u32;
                let cols = (f32::from(rect.size.width) / f32::from(width)) as u32;
                if rows == 0 || cols == 0 {
                    return;
                }
                let (rows, cols) = stream::size(rows, cols);
                let _ = pane.update(cx, |pane, cx| {
                    if let Some(tab) = pane.find(&id) {
                        let old = tab.parser.screen().size();
                        tab.fit(rows, cols);
                        if old != tab.parser.screen().size() {
                            cx.notify();
                        }
                    }
                });
            })
            .id("terminal-screen")
            .flex_1()
            .min_h_0()
            .min_w_0()
            .bg(theme.surface)
            .p(px(8.))
            .overflow_hidden()
            .track_focus(&self.focus)
            .tab_index(0)
            .cursor_text()
            .on_mouse_down(
                MouseButton::Left,
                cx.listener(|pane, _, window, _| pane.focus.focus(window)),
            )
            .on_key_down(cx.listener(Self::key))
            .on_scroll_wheel(cx.listener(|pane, event: &ScrollWheelEvent, _, cx| {
                if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                    let grid = tab.parser.screen_mut();
                    let amount =
                        f32::from(event.delta.pixel_delta(px(LINE_HEIGHT)).y) / LINE_HEIGHT;
                    grid.set_scrollback(
                        grid.scrollback()
                            .saturating_add_signed(amount.round() as isize),
                    );
                    cx.stop_propagation();
                    cx.notify();
                }
            }))
            .child(
                div()
                    .size_full()
                    .overflow_hidden()
                    .font_family(family)
                    .text_size(px(FONT_SIZE))
                    .line_height(px(LINE_HEIGHT))
                    .whitespace_nowrap()
                    .children((0..screen.size().0.get()).map(|r| {
                        div()
                            .h(px(LINE_HEIGHT))
                            .child(screen::line(screen, r, cursor, theme))
                    })),
            )
    }

    fn toolbar(&self, theme: Theme, cx: &Context<Self>) -> Div {
        pane::toolbar(theme)
            .child(icon("term", 13., theme.muted))
            .child(
                row()
                    .id("terminal-tabs")
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .overflow_x_scroll()
                    .children(self.tabs.iter().enumerate().map(|(index, tab)| {
                        let title = if tab.info.title.is_empty() {
                            tab.info.cwd.clone()
                        } else {
                            tab.info.title.clone()
                        };
                        pane::tab(
                            ("terminal-tab", index),
                            title,
                            index == self.selected,
                            theme,
                        )
                        .on_click(cx.listener(move |pane, _, window, cx| {
                            pane.selected = index;
                            pane.focus.focus(window);
                            cx.notify();
                        }))
                        .child(
                            icon_button(
                                ("terminal-close", index),
                                "close",
                                tt("Close terminal tab"),
                                theme,
                            )
                            .disabled(self.busy())
                            .size(11.)
                            .hit_size(20.)
                            .on_click(cx.listener(
                                move |pane, _, window, cx| {
                                    cx.stop_propagation();
                                    pane.close(index, window, cx);
                                },
                            )),
                        )
                    })),
            )
            .child(
                icon_button("terminal-new", "plus", tt("New terminal tab"), theme)
                    .disabled(self.busy())
                    .on_click(cx.listener(|pane, _, window, cx| {
                        pane.focus.focus(window);
                        pane.create(String::new(), None, cx);
                    })),
            )
    }
}

impl Render for Terminal {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let frame = pane::frame(theme);
        if let Some(device) = &self.remote {
            let name = if device.is_empty() {
                tt("another computer")
            } else {
                device
            };
            return frame.child(pane::empty(
                "term",
                format_tt(
                    "This session runs on {0}; terminals open on the computer a session runs on.",
                    &[&name],
                ),
                "",
                theme,
            ));
        }
        if self.listing.loading() {
            return frame.child(pane::loading(theme));
        }
        if let Some(error) = self.listing.error() {
            return frame.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|pane, _, _, cx| pane.load(cx)),
            ));
        }
        let mut frame = frame.child(self.toolbar(theme, cx));
        if let Some(error) = self.creating.error().or_else(|| self.closing.error()) {
            frame = frame.child(pane::error(error.to_owned(), theme));
        }
        let Some(tab) = self.tabs.get(self.selected) else {
            return frame.child(if self.creating.loading() {
                pane::loading(theme)
            } else {
                pane::empty(
                    "term",
                    tt("No terminal tabs"),
                    tt("Open a new terminal tab."),
                    theme,
                )
            });
        };
        let cwd = tab.info.cwd.clone();
        let output = tab.parser.screen().contents();
        frame = frame.child(self.viewport(tab, theme, window, cx));
        if let Some(notice) = &tab.notice {
            frame = frame.child(
                row()
                    .p_2()
                    .text_color(theme.warn)
                    .child(notice.clone())
                    .when(tab.failed, |bar| {
                        bar.child(button("terminal-retry", tt("Retry"), theme).on_click(
                            cx.listener(|pane, _, _, cx| {
                                if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                                    tab.attach(pane.ctx.service.clone(), None, cx);
                                    cx.notify();
                                }
                            }),
                        ))
                    }),
            );
        }
        if let Some(code) = tab.info.exit_code {
            let id = tab.info.terminal_id.clone();
            return frame.child(
                row()
                    .gap(px(9.))
                    .p_2()
                    .child(tt("Process exited with code"))
                    .child(code.to_string())
                    .child(
                        button("terminal-restart", tt("Restart"), theme)
                            .disabled(self.busy())
                            .on_click(cx.listener(move |pane, _, window, cx| {
                                pane.focus.focus(window);
                                pane.create(cwd.clone(), Some(id.clone()), cx);
                            })),
                    ),
            );
        }
        frame.child(
            row()
                .gap_1()
                .px_2()
                .when(tab.input.is_none() && !tab.failed, |bar| {
                    bar.child(tt("Reconnecting…"))
                })
                .child(
                    div()
                        .flex_1()
                        .min_w_0()
                        .truncate()
                        .text_color(theme.muted)
                        .child(cwd.clone()),
                )
                .child(copy_button(
                    "terminal-copy-path",
                    "folder",
                    tt("Copy working directory"),
                    theme,
                    move || cwd.clone(),
                ))
                .child(copy_button(
                    "terminal-copy",
                    "copy",
                    tt("Copy terminal output"),
                    theme,
                    move || output.clone(),
                ))
                .child(
                    icon_button("terminal-paste", "clipboard", tt("Paste"), theme)
                        .disabled(tab.failed)
                        .on_click(cx.listener(|pane, _, window, cx| pane.paste(window, cx))),
                )
                .child(
                    icon_button("terminal-clear", "trash", tt("Clear terminal"), theme).on_click(
                        cx.listener(|pane, _, _, cx| {
                            if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                                tab.parser.screen_mut().clear_scrollback();
                                tab.parser.process(b"\x1b[2J\x1b[H");
                                cx.notify();
                            }
                        }),
                    ),
                ),
        )
    }
}
