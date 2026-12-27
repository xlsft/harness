use gpui::{Context, Div, Focusable, FontWeight, Window, div, prelude::*, px};
use harness_links::browser_address;
use harness_locales::tt;
use harness_ui::{
    Button, LoaderSize, Theme, button, column, compact_loading_row, icon, list_action,
    loading_mark, panel, row, wordmark,
};

use super::{Command, Screen, Shell};

const LOCAL_SERVER: &str = "http://localhost:3737";

fn normalized(server: &str) -> &str {
    server.trim().trim_end_matches('/')
}

impl Shell {
    pub(super) fn show_login(
        &mut self,
        server: String,
        managed: bool,
        pending: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let address = if !managed && server.is_empty() {
            LOCAL_SERVER.into()
        } else {
            server
        };
        // Keep edits made while requesting a device code if that request failed.
        if managed
            || pending
            || !matches!(
                self.screen,
                Screen::Login {
                    pending: true,
                    managed: false
                } | Screen::Verification { managed: false, .. }
                    | Screen::Cancelling { managed: false }
            )
        {
            self.server
                .update(cx, |input, cx| input.set_value(address, window, cx));
        }
        self.screen = Screen::Login { managed, pending };
        if !managed && !pending {
            self.server.read(cx).focus_handle(cx).focus(window);
        }
    }

    pub(super) fn login(&mut self, cx: &mut Context<Self>) {
        if !matches!(self.screen, Screen::Login { pending: false, .. }) {
            return;
        }
        let server = normalized(self.server.read(cx).value());
        if server.is_empty() {
            return;
        }
        if !browser_address(server) || server.contains(['?', '#']) {
            self.error = Some(tt("auth.server.invalid").into());
            cx.notify();
            return;
        }
        if self.dispatch(Command::Login(server.to_owned()), cx)
            && let Screen::Login { pending, .. } = &mut self.screen
        {
            *pending = true;
        }
    }

    pub(super) fn verify_login(&mut self, uri: String, code: String, cx: &mut Context<Self>) {
        // A device code can already be in the window queue when cancellation is dispatched.
        let Screen::Login {
            pending: true,
            managed,
        } = self.screen
        else {
            return;
        };
        cx.open_url(&uri);
        self.screen = Screen::Verification { uri, code, managed };
    }

    fn cancel_login(&self, cx: &mut Context<Self>) -> Button {
        button("cancel", tt("common.action.cancel"))
            .hit_size(32.)
            .on_click(cx.listener(|this, _, _, cx| {
                let Screen::Verification { managed, .. } = this.screen else {
                    return;
                };
                if this.dispatch(Command::CancelLogin, cx) {
                    // Show the form now. Wait for the worker to drop the previous attempt
                    // before accepting another submission or verification code.
                    this.screen = Screen::Cancelling { managed };
                }
            }))
    }

    fn server_form(&self, managed: bool, pending: bool, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let server = self.server.read(cx).value();
        let cancelling = matches!(self.screen, Screen::Cancelling { .. });
        column()
            .gap_3()
            .child(
                column()
                    .gap(px(6.))
                    .child(tt("common.label.server"))
                    .child(column().debug_selector(|| "login-server".into()).when_else(
                        managed || cancelling,
                        |field| {
                            field.child(
                                self.server
                                    .read(cx)
                                    .read_only_view(cx)
                                    .text_color(theme.text),
                            )
                        },
                        |field| field.child(self.server.clone()),
                    ))
                    .when(managed, |field| {
                        field.child(
                            div()
                                .text_size(px(11.5))
                                .child(tt("settings.preferences.managed")),
                        )
                    }),
            )
            .child(
                column().debug_selector(|| "login-submit".into()).child(
                    button(
                        "login",
                        if pending {
                            tt("common.status.connecting")
                        } else {
                            tt("account.action.signIn")
                        },
                    )
                    .size(12.5)
                    .hit_size(36.)
                    .primary()
                    .disabled(pending || cancelling || normalized(server).is_empty())
                    .on_click(cx.listener(|this, _, _, cx| this.login(cx))),
                ),
            )
    }

    fn verification(&self, uri: String, code: &str, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        panel()
            .debug_selector(|| "verification".into())
            .rounded(theme.box_radius)
            .border_color(theme.line_strong)
            .p_4()
            .gap_3()
            .text_color(theme.muted)
            .child(tt("auth.device.codePrompt"))
            .child(
                div()
                    .text_center()
                    .text_size(px(24.))
                    .line_height(px(32.))
                    .text_color(theme.strong)
                    .child(
                        code.chars()
                            .map(|c| c.to_string())
                            .collect::<Vec<_>>()
                            .join("\u{2009}"),
                    ),
            )
            .child(
                compact_loading_row("verification-wait", tt("auth.device.wait"))
                    .debug_selector(|| "verification-wait".into()),
            )
            .child(
                row()
                    .gap_2()
                    .child(
                        column()
                            .flex_1()
                            .debug_selector(|| "verification-open".into())
                            .child(
                                button("browser", tt("auth.device.reopen"))
                                    .hit_size(32.)
                                    .on_click(move |_, _, cx| cx.open_url(&uri)),
                            ),
                    )
                    .child(
                        column()
                            .flex_1()
                            .debug_selector(|| "verification-cancel".into())
                            .child(self.cancel_login(cx)),
                    ),
            )
    }

    pub(super) fn connection(&self, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        if matches!(self.screen, Screen::Connecting) {
            return super::header::drag_region()
                .flex()
                .flex_col()
                .justify_center()
                .items_center()
                .gap_4()
                .child(
                    loading_mark("application-startup", LoaderSize::Fullscreen)
                        .debug_selector(|| "application-loading".into()),
                )
                .when_some(self.error.as_ref(), |view, error| {
                    view.child(failure(error))
                });
        }
        if let Screen::Upgrade(reason) = &self.screen {
            return column()
                .flex_1()
                .px(px(20.))
                .justify_center()
                .items_center()
                .child(
                    column()
                        .w_full()
                        .max_w(px(420.))
                        .gap_4()
                        .child(wordmark(229., theme.strong))
                        .child(
                            div()
                                .text_size(px(17.))
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(theme.strong)
                                .child(tt("auth.upgrade.title")),
                        )
                        .child(
                            div()
                                .text_size(px(13.))
                                .line_height(px(20.8))
                                .text_color(theme.text)
                                .child(reason.clone()),
                        )
                        .when_some(self.error.as_ref(), |card, error| {
                            card.child(failure(error))
                        })
                        .child(
                            row()
                                .gap_2()
                                .child(
                                    button("releases", tt("common.action.download"))
                                        .primary()
                                        .on_click(|_, _, cx| {
                                            cx.open_url(
                                                "https://github.com/xlsft/harness/releases/latest",
                                            )
                                        }),
                                )
                                .child(
                                    button("disconnect", tt("auth.upgrade.disconnect")).on_click(
                                        cx.listener(|this, _, _, cx| {
                                            if this.dispatch(Command::Logout, cx) {
                                                this.screen = Screen::Connecting;
                                            }
                                        }),
                                    ),
                                ),
                        ),
                );
        }
        let card = column()
            .w_full()
            .max_w(px(420.))
            .gap_6()
            .text_size(px(12.))
            .text_color(theme.muted)
            .child(
                column().gap_4().child(wordmark(229., theme.strong)).child(
                    column()
                        .gap(px(6.))
                        .child(
                            div()
                                .text_size(px(17.))
                                .font_weight(FontWeight::SEMIBOLD)
                                .text_color(theme.strong)
                                .child(tt("about.tagline")),
                        )
                        .child(
                            div()
                                .text_size(px(13.))
                                .line_height(px(20.8))
                                .text_color(theme.text)
                                .child(tt("about.description")),
                        ),
                ),
            );
        let card = match &self.screen {
            Screen::Login { managed, pending } => {
                card.child(self.server_form(*managed, *pending, cx))
            }
            Screen::Cancelling { managed } => card.child(self.server_form(*managed, false, cx)),
            Screen::Verification { uri, code, .. } => {
                card.child(self.verification(uri.clone(), code, cx))
            }
            Screen::Offline(error) => card
                .child(failure(error))
                .when(self.active_host.is_some(), |card| {
                    card.child(button("switch-local", tt("host.label.local")).on_click(
                        cx.listener(|this, _, _, cx| {
                            this.switch_host(None, cx);
                        }),
                    ))
                })
                .child(
                    button("retry", tt("common.action.retry"))
                        .primary()
                        .on_click(cx.listener(|this, _, _, cx| {
                            if this.dispatch(Command::Retry, cx) {
                                this.screen = Screen::Connecting;
                            }
                        })),
                ),
            _ => card,
        };
        column()
            .flex_1()
            .px(px(20.))
            .child(column().flex_1().justify_center().items_center().child(
                card.when_some(self.error.as_ref(), |card, error| {
                    card.child(failure(error))
                }),
            ))
            .child(links())
    }
}

fn failure(message: &str) -> Div {
    let theme = Theme::current();

    div()
        .debug_selector(|| "login-error".into())
        .border_1()
        .border_color(theme.bad)
        .text_color(theme.bad)
        .px(px(10.))
        .py(px(6.))
        .child(message.to_owned())
}

fn links() -> Div {
    let theme = Theme::current();

    let links = [
        ("harness.xlsft.com", "https://harness.xlsft.com"),
        ("GitHub", "https://github.com/xlsft/harness"),
        (
            tt("about.links.selfHost"),
            "https://github.com/xlsft/harness/tree/main/deploy",
        ),
    ];
    row()
        .justify_center()
        .flex_wrap()
        .gap_4()
        .py_4()
        .text_size(px(11.5))
        .text_color(theme.muted)
        .children(links.map(|(label, url)| {
            list_action(row().id(url))
                .gap_1()
                .child(label)
                .child(icon("arrow-up-right", 11., theme.muted))
                .on_click(move |_, _, cx| cx.open_url(url))
        }))
}
