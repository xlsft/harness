//! Interactive session terminals. Detaching the view leaves the sidecar process alive.
mod cursor;
mod focus;
mod input;
mod mouse;
mod screen;
mod selection;
mod stream;
mod viewport;

use super::{PaneContext, resource::Resource};
use gpui::{
    AnyView, App, ClipboardItem, Context, Div, FocusHandle, KeyDownEvent, PromptButton,
    PromptLevel, Window, div, prelude::*, px,
};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, copy_button, icon, icon_button, pane, row};
use harness_wire::harness::agent::v1::{
    CreateTerminalRequest, CreateTerminalResponse, KillTerminalRequest, ListTerminalsRequest,
    ListTerminalsResponse,
};
use stream::Tab;

struct Terminal {
    ctx: PaneContext,
    remote: Option<String>,
    tabs: Vec<Tab>,
    selected: usize,
    wanted: Option<String>,
    missing: bool,
    cursor: cursor::Cursor,
    focus: FocusHandle,
    listing: Resource<ListTerminalsResponse>,
    creating: Resource<CreateTerminalResponse>,
    closing: Resource<()>,
    confirming: bool,
    focused: bool,
    _focus: [gpui::Subscription; 3],
    _requests: gpui::Subscription,
}

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    let remote = ctx.session.as_ref().and_then(|session| {
        let state = session.read().ok()?;
        let info = state.info()?;
        info.remote.then(|| info.device_name.clone())
    });
    cx.new(|cx| {
        let focus = cx.focus_handle();
        let subscriptions = [
            cx.on_focus(&focus, window, Terminal::focus_changed),
            cx.on_blur(&focus, window, Terminal::focus_changed),
            cx.observe_window_activation(window, Terminal::focus_changed),
        ];
        let mut pane = Terminal {
            ctx,
            remote,
            tabs: Vec::new(),
            selected: 0,
            wanted: None,
            missing: false,
            cursor: Default::default(),
            focus,
            focused: false,
            _focus: subscriptions,
            listing: Resource::default(),
            creating: Resource::default(),
            closing: Resource::default(),
            confirming: false,
            // Wait for in-flight creates, confirmations and kills before listing.
            _requests: cx.observe_self(|pane: &mut Terminal, cx| {
                for (index, tab) in pane.tabs.iter_mut().enumerate() {
                    tab.report_focus(pane.focused && index == pane.selected);
                }
                if pane.wanted.is_some() && !pane.busy() && pane.listing.error().is_none() {
                    pane.load(cx);
                }
            }),
        };
        if pane.remote.is_none() && !pane.ctx.session_id.is_empty() {
            pane.focus.focus(window);
            pane.focused = window.is_window_active();
            pane.load(cx);
        }
        pane
    })
    .into()
}

pub(crate) fn reveal_terminal(view: &AnyView, id: String, window: &mut Window, cx: &mut App) {
    let Ok(terminal) = view.clone().downcast::<Terminal>() else {
        return;
    };
    terminal.update(cx, |pane, cx| {
        if pane.remote.is_some() || id.is_empty() {
            return;
        }
        pane.focus.focus(window);
        pane.missing = false;
        if let Some(index) = pane.tabs.iter().position(|t| t.info.terminal_id == id) {
            pane.selected = index;
            pane.wanted = None;
            pane.listing.clear();
        } else {
            pane.wanted = Some(id);
            if !pane.listing.loading() {
                pane.listing.clear();
            }
        }
        cx.notify();
    });
}

impl Terminal {
    fn focus_changed(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        self.focused = self.focus.is_focused(window) && window.is_window_active();
        cx.notify();
    }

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
                    if info.session_id != pane.ctx.session_id
                        || info.terminal_id.is_empty()
                        || pane.find(&info.terminal_id).is_some()
                    {
                        continue;
                    }
                    let mut tab = Tab::new(info);
                    tab.attach(pane.ctx.service.clone(), None, cx);
                    pane.tabs.push(tab);
                }
                let target = pane.ctx.section.take().unwrap_or_default();
                if let Some(id) = pane.wanted.take() {
                    if let Some(index) = pane.tabs.iter().position(|t| t.info.terminal_id == id) {
                        pane.selected = index;
                    } else {
                        pane.missing = true;
                    }
                    return;
                }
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
                    return Err(tt("terminal.error.tabEnded").into());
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
                pane.missing = false;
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
            tt("session.terminal.killConfirm"),
            Some(&tab.info.title),
            &[
                PromptButton::cancel(tt("common.action.cancel")),
                PromptButton::new(tt("session.terminal.kill")),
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
            tab.notice = Some(tt("session.terminal.pasteRestriction").into());
        }
        cx.notify();
    }

    fn key(&mut self, event: &KeyDownEvent, window: &mut Window, cx: &mut Context<Self>) {
        let key = &event.keystroke;
        let clipboard = key.modifiers.platform || (key.modifiers.control && key.modifiers.shift);
        if key.modifiers.shift
            && !key.modifiers.platform
            && matches!(key.key.as_str(), "pageup" | "pagedown")
        {
            if let Some(tab) = self.tabs.get_mut(self.selected) {
                let screen = tab.parser.screen_mut();
                let page = isize::try_from(screen.size().0.get().saturating_sub(1)).unwrap_or(1);
                let delta = if key.key == "pageup" { page } else { -page };
                screen.set_scrollback(screen.scrollback().saturating_add_signed(delta));
                tab.selection = Default::default();
                cx.notify();
            }
        } else if (clipboard && key.key == "c") || (key.modifiers.control && key.key == "insert") {
            if let Some(text) = self
                .tabs
                .get(self.selected)
                .and_then(|tab| tab.selection.text(tab.parser.screen()))
            {
                cx.write_to_clipboard(ClipboardItem::new_string(text));
            }
        } else if (key.key == "v" && clipboard) || (key.modifiers.shift && key.key == "insert") {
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
                            pane.missing = false;
                            pane.selected = index;
                            pane.focus.focus(window);
                            cx.notify();
                        }))
                        .child(
                            icon_button(
                                ("terminal-close", index),
                                "close",
                                tt("session.terminal.closeTab"),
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
            .child(self.cursor.menu(theme, cx))
            .child(
                icon_button("terminal-new", "plus", tt("session.terminal.newTab"), theme)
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
                tt("session.terminal.remoteFallback")
            } else {
                device
            };
            return frame.child(pane::empty(
                "term",
                format_tt("terminal.availability.remote", &[&name]),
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
        if self.missing {
            frame = frame.child(pane::error(tt("terminal.error.tabEnded").to_owned(), theme));
        }
        if let Some(error) = self.creating.error().or_else(|| self.closing.error()) {
            frame = frame.child(pane::error(error.to_owned(), theme));
        }
        let Some(tab) = self.tabs.get(self.selected) else {
            return frame.child(if self.creating.loading() {
                pane::loading(theme)
            } else {
                pane::empty(
                    "term",
                    tt("terminal.tabs.empty"),
                    tt("terminal.tabs.emptyHint"),
                    theme,
                )
            });
        };
        let cwd = tab.info.cwd.clone();
        let selection = tab.selection.text(tab.parser.screen());
        let label = if selection.is_some() {
            tt("common.action.copySelection")
        } else {
            tt("terminal.action.copyOutput")
        };
        let output = selection
            .clone()
            .unwrap_or_else(|| tab.parser.screen().contents());
        frame = frame.child(self.viewport(tab, theme, window, cx));
        if let Some(notice) = &tab.notice {
            frame = frame.child(
                row()
                    .p_2()
                    .text_color(theme.warn)
                    .child(notice.clone())
                    .when(tab.failed, |bar| {
                        bar.child(
                            button("terminal-retry", tt("common.action.retry"), theme).on_click(
                                cx.listener(|pane, _, _, cx| {
                                    if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                                        tab.attach(pane.ctx.service.clone(), None, cx);
                                        cx.notify();
                                    }
                                }),
                            ),
                        )
                    }),
            );
        }
        if let Some(code) = tab.info.exit_code {
            let id = tab.info.terminal_id.clone();
            return frame.child(
                row()
                    .gap(px(9.))
                    .p_2()
                    .child(tt("terminal.process.exitCode"))
                    .child(code.to_string())
                    .child(
                        button("terminal-restart", tt("terminal.action.restart"), theme)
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
                    bar.child(tt("terminal.status.reconnecting"))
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
                    tt("terminal.action.copyDirectory"),
                    theme,
                    move || cwd.clone(),
                ))
                .when_some(selection, |bar, text| {
                    bar.child(
                        icon_button(
                            "terminal-add",
                            "plus",
                            tt("composer.action.addToPrompt"),
                            theme,
                        )
                        .on_click(cx.listener(
                            move |pane, _, window, cx| pane.ctx.append_draft(&text, window, cx),
                        )),
                    )
                })
                .child(copy_button(
                    "terminal-copy",
                    "copy",
                    label,
                    theme,
                    move || output.clone(),
                ))
                .child(
                    icon_button(
                        "terminal-paste",
                        "clipboard",
                        tt("common.action.paste"),
                        theme,
                    )
                    .disabled(tab.failed)
                    .on_click(cx.listener(|pane, _, window, cx| pane.paste(window, cx))),
                )
                .child(
                    icon_button(
                        "terminal-clear",
                        "trash",
                        tt("terminal.action.clear"),
                        theme,
                    )
                    .on_click(cx.listener(|pane, _, _, cx| {
                        if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                            tab.selection = Default::default();
                            tab.parser.screen_mut().clear_scrollback();
                            tab.parser.process(b"\x1b[2J\x1b[H");
                            cx.notify();
                        }
                    })),
                ),
        )
    }
}
