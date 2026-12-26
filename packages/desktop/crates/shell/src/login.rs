use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, button, column, panel};

use super::{Command, Screen, Shell};

impl Shell {
    pub(super) fn login(&mut self, cx: &mut Context<Self>) {
        if !matches!(self.screen, Screen::Login { pending: false, .. }) {
            return;
        }
        let server = self.server.read(cx).value().trim().to_owned();
        if server.is_empty() {
            self.error = Some(tt("auth.server.prompt").into());
            cx.notify();
            return;
        }
        if self.dispatch(Command::Login(server), cx)
            && let Screen::Login { pending, .. } = &mut self.screen
        {
            *pending = true;
        }
    }

    pub(super) fn connection(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let card = panel(theme).w_full().max_w(px(440.)).p_5().gap_3().child(
            div()
                .text_size(px(18.))
                .text_color(theme.strong)
                .child("harness"),
        );
        let card = match &self.screen {
            Screen::Login { managed, pending } => card
                .child(tt("auth.server.url"))
                .when(*managed || *pending, |card| {
                    card.child(self.server.read(cx).value().to_owned())
                })
                .when(!managed && !pending, |card| card.child(self.server.clone()))
                .when(*pending, |card| card.child(tt("auth.device.waiting")))
                .when(!pending, |card| {
                    card.child(
                        button("login", tt("auth.device.signIn"), theme)
                            .primary()
                            .on_click(cx.listener(|this, _, _, cx| this.login(cx))),
                    )
                }),
            Screen::Verification { uri, code } => {
                let uri = uri.clone();
                card.child(tt("auth.device.codePrompt"))
                    .child(
                        div()
                            .text_size(px(22.))
                            .text_color(theme.strong)
                            .child(code.clone()),
                    )
                    .child(
                        button("browser", tt("common.action.openBrowser"), theme)
                            .primary()
                            .on_click(move |_, _, cx| cx.open_url(&uri)),
                    )
            }
            Screen::Offline(error) => card.child(error.clone()).child(
                button("retry", tt("common.action.retry"), theme)
                    .primary()
                    .on_click(cx.listener(|this, _, _, cx| {
                        if this.dispatch(Command::Retry, cx) {
                            this.screen = Screen::Connecting;
                        }
                    })),
            ),
            _ => card.child(tt("common.status.connecting")),
        };
        column()
            .flex_1()
            .p_4()
            .justify_center()
            .items_center()
            .child(card.when(
                matches!(
                    self.screen,
                    Screen::Verification { .. } | Screen::Login { pending: true, .. }
                ),
                |card| {
                    card.child(
                        button("cancel", tt("common.action.cancel"), theme).on_click(cx.listener(
                            |this, _, _, cx| {
                                this.dispatch(Command::CancelLogin, cx);
                            },
                        )),
                    )
                },
            ))
    }
}
