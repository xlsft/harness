use super::{Account, Resource};
use gpui::{Context, Div, Entity, Subscription, Window, prelude::*, px};
use harness_input::{Changed, Placeholder, Submit, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, button, column, pane, row};
use harness_wire::harness::auth::v1::{ChangePasswordRequest, ChangePasswordResponse, UserSource};

pub(super) struct Password {
    fields: [Entity<TextInput>; 3],
    _listeners: Vec<Subscription>,
    others: bool,
    result: Resource<ChangePasswordResponse>,
}

fn valid(current: &str, next: &str, confirm: &str) -> bool {
    !current.is_empty() && (8..=128).contains(&next.chars().count()) && next == confirm
}

impl Password {
    pub(super) fn new(window: &mut Window, cx: &mut Context<Account>) -> Self {
        let mut listeners = Vec::new();
        let fields = [
            Placeholder::Localized(|| tt("account.password.current")),
            Placeholder::Localized(|| tt("account.password.new")),
            Placeholder::Localized(|| tt("account.password.repeat")),
        ]
        .map(|hint| {
            let input = cx.new(|cx| TextInput::password(hint, window, cx));
            listeners.push(cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify()));
            listeners.push(cx.subscribe_in(
                &input,
                window,
                |account, _, _: &Submit, window, cx| account.change_password(window, cx),
            ));
            input
        });
        Self {
            fields,
            _listeners: listeners,
            others: false,
            result: Resource::default(),
        }
    }

    fn ready(&self, cx: &Context<Account>) -> bool {
        let [current, next, confirm] = self.fields.each_ref().map(|field| field.read(cx).value());
        valid(current, next, confirm) && !self.result.loading()
    }

    pub(super) fn view(&self, theme: Theme, cx: &mut Context<Account>) -> Div {
        let ready = self.ready(cx);
        let confirm = self.fields[2].read(cx).value();
        let mismatch = !confirm.is_empty() && confirm != self.fields[1].read(cx).value();
        column()
            .gap(px(8.))
            .flex_none()
            .child(pane::section(tt("account.password.title"), theme))
            .child(tt("account.password.hint"))
            .children(self.fields.clone())
            .child(pane::setting(
                tt("account.password.others"),
                pane::switch(
                    "revoke-others",
                    tt("account.password.others"),
                    self.others,
                    theme,
                )
                .disabled(self.result.loading())
                .on_click(cx.listener(|this, _, _, cx| {
                    this.password.others = !this.password.others;
                    cx.notify();
                })),
                theme,
            ))
            .when(mismatch, |body| {
                body.child(pane::error(tt("account.password.mismatch"), theme))
            })
            .when_some(self.result.error(), |body, error| {
                body.child(pane::error(error.to_owned(), theme))
            })
            .child(
                row()
                    .justify_end()
                    .gap_2()
                    .when(self.result.data().is_some(), |line| {
                        line.child(tt("account.password.changed"))
                    })
                    .child(
                        button("change-password", tt("account.password.change"), theme)
                            .disabled(!ready)
                            .primary()
                            .on_click(
                                cx.listener(|this, _, window, cx| this.change_password(window, cx)),
                            ),
                    ),
            )
    }
}

impl Account {
    pub(super) fn local_password(&self) -> bool {
        self.profile.data().is_some_and(|user| {
            matches!(user.source(), UserSource::Local | UserSource::Unspecified)
        })
    }

    fn change_password(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if !self.local_password() || !self.password.ready(cx) {
            return;
        }
        let request = ChangePasswordRequest {
            current_password: self.password.fields[0].read(cx).value().to_owned(),
            new_password: self.password.fields[1].read(cx).value().to_owned(),
            revoke_other_sessions: self.password.others,
        };
        // Never keep a submitted password in the input's undo history or a pending view.
        for field in &self.password.fields {
            field.update(cx, |input, cx| input.set_value("", window, cx));
        }
        self.password.others = false;
        let service = self.ctx.service.clone();
        self.password.result.load_then(
            cx,
            |this| &mut this.password.result,
            async move { service.change_password(request).await },
            |this, cx| this.load_devices(cx),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::valid;
    #[test]
    fn password_confirmation_checks_characters_and_preserves_whitespace() {
        assert!(valid("old", "长长长长长长长 ", "长长长长长长长 "));
        assert!(!valid("old", "密码", "密码"));
        assert!(!valid("old", "abcdefgh", "abcdefgi"));
        assert!(!valid("", "abcdefgh", "abcdefgh"));
        assert!(!valid("old", &"x".repeat(129), &"x".repeat(129)));
    }
}
