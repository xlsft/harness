#[cfg(test)]
mod tests;

use super::*;
use TrackerAuthMethod::*;
use gpui::{Entity, Subscription};
use harness_input::{Changed, TextInput};

pub(super) struct Editor {
    provider: TrackerCapabilities,
    draft: TrackerConnectionInput,
    name: Entity<TextInput>,
    address: Entity<TextInput>,
    login: Entity<TextInput>,
    client: Entity<TextInput>,
    secret: Entity<TextInput>,
    options: Vec<Entity<TextInput>>,
    _listeners: Vec<Subscription>,
}

fn label(method: TrackerAuthMethod) -> &'static str {
    match method {
        Password => tt("trackers.auth.password"),
        Token => tt("trackers.auth.token"),
        EmailToken => tt("trackers.auth.emailToken"),
        Oauth => tt("trackers.auth.oauth"),
        VcsConnection => tt("trackers.auth.host"),
        Unspecified => "",
    }
}

fn credential_notice(
    draft: &TrackerConnectionInput,
    address: &str,
    secret: &str,
) -> Option<&'static str> {
    if draft.id.is_empty() || draft.base_url.trim() == address.trim() {
        return None;
    }
    if matches!(draft.auth(), Oauth | VcsConnection) {
        return Some(tt("trackers.address.newConnection"));
    }
    secret
        .trim()
        .is_empty()
        .then(|| tt("trackers.address.reenter"))
}

fn set_secret(input: &mut TrackerConnectionInput, value: &str) {
    let value = (!value.is_empty()).then(|| value.to_owned());
    match input.auth() {
        Oauth => input.oauth_client_secret = value,
        Token | Password | EmailToken => input.secret = value,
        _ => {}
    }
}

impl Editor {
    pub(super) fn new(
        provider: &TrackerCapabilities,
        saved: Option<&TrackerConnection>,
        window: &mut Window,
        cx: &mut Context<Trackers>,
    ) -> Self {
        let draft = saved
            .map(actions::input)
            .unwrap_or_else(|| TrackerConnectionInput {
                provider: provider.provider.clone(),
                auth: provider.auth_methods().next().unwrap_or(Token).into(),
                enabled: true,
                ..Default::default()
            });
        let mut field = |placeholder: &str, value: &str| {
            cx.new(|cx| {
                let mut field = TextInput::single_line(placeholder.to_owned(), window, cx);
                field.set_value(value, window, cx);
                field
            })
        };
        let name = field(&provider.display_name, &draft.name);
        let address = field(
            if provider.default_base_url.is_empty() {
                &provider.base_url_placeholder
            } else {
                &provider.default_base_url
            },
            &draft.base_url,
        );
        let login = field("", &draft.login);
        let client = field("", &draft.oauth_client_id);
        let options: Vec<_> = provider
            .option_fields
            .iter()
            .map(|option| {
                field(
                    &option.placeholder,
                    draft
                        .options
                        .get(&option.key)
                        .unwrap_or(&option.default_value),
                )
            })
            .collect();
        let secret = cx.new(|cx| {
            TextInput::password(
                if saved.is_some_and(|s| s.has_secret) {
                    tt("trackers.auth.keep")
                } else {
                    ""
                },
                window,
                cx,
            )
        });
        let mut listeners: Vec<_> = [&name, &login, &client, &secret]
            .into_iter()
            .chain(options.iter())
            .map(|field| cx.subscribe(field, |this, _, _: &Changed, cx| this.edited(cx)))
            .collect();
        listeners.push(
            cx.subscribe_in(&address, window, |this, _, _: &Changed, window, cx| {
                if let Some(editor) = &this.editor {
                    editor
                        .secret
                        .update(cx, |input, cx| input.set_value("", window, cx));
                }
                this.edited(cx);
            }),
        );
        Self {
            provider: provider.clone(),
            draft,
            name,
            address,
            login,
            client,
            secret,
            options,
            _listeners: listeners,
        }
    }

    fn request(&self, cx: &App) -> TrackerConnectionInput {
        let mut input = self.draft.clone();
        input.name = self.name.read(cx).value().trim().into();
        input.base_url = self.address.read(cx).value().trim().into();
        input.login = if matches!(input.auth(), Password | EmailToken) {
            self.login.read(cx).value().trim().into()
        } else {
            String::new()
        };
        input.oauth_client_id = if input.auth() == Oauth {
            self.client.read(cx).value().trim().into()
        } else {
            String::new()
        };
        set_secret(&mut input, self.secret.read(cx).value());
        for (option, field) in self.provider.option_fields.iter().zip(&self.options) {
            input
                .options
                .insert(option.key.clone(), field.read(cx).value().trim().into());
        }
        input
    }

    fn valid(&self, cx: &App) -> bool {
        !self.name.read(cx).value().trim().is_empty()
            && credential_notice(
                &self.draft,
                self.address.read(cx).value(),
                self.secret.read(cx).value(),
            )
            .is_none()
            && self
                .provider
                .option_fields
                .iter()
                .zip(&self.options)
                .all(|(option, field)| {
                    !option.required || !field.read(cx).value().trim().is_empty()
                })
            && [
                &self.name,
                &self.address,
                &self.login,
                &self.client,
                &self.secret,
            ]
            .into_iter()
            .chain(self.options.iter())
            .all(|f| !f.read(cx).composing())
    }

    pub(super) fn render(
        &self,
        scope: TrackerConnectionScope,
        theme: Theme,
        cx: &Context<Trackers>,
    ) -> Div {
        let mut content = column()
            .gap(px(10.))
            .child(pane::section(self.provider.display_name.clone(), theme))
            .child(pane::field(
                tt("common.field.name"),
                self.name.clone(),
                theme,
            ))
            .child(pane::field(
                tt("common.field.url"),
                self.address.clone(),
                theme,
            ));
        let auth = self.draft.auth();
        let mut methods = row().flex_wrap().gap(px(4.));
        for method in self.provider.auth_methods().filter(|m| *m != Unspecified) {
            methods = methods.child(
                button(("tracker-method", method as usize), label(method), theme)
                    .selected(method == auth)
                    .on_click(cx.listener(move |this, _, window, cx| {
                        if let Some(editor) = &mut this.editor
                            && editor.draft.auth() != method
                        {
                            editor.draft.auth = method.into();
                            editor
                                .secret
                                .update(cx, |input, cx| input.set_value("", window, cx));
                            this.edited(cx);
                        }
                    })),
            );
        }
        content = content.child(methods);
        let hint = self.provider.auth_hints.iter().find(|h| h.method() == auth);
        if matches!(auth, Password | EmailToken) {
            let login = hint
                .map(|h| h.login_label.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| {
                    if auth == EmailToken {
                        tt("trackers.auth.email")
                    } else {
                        tt("trackers.auth.login")
                    }
                });
            content = content.child(pane::field(login.to_owned(), self.login.clone(), theme));
        }
        if auth == Oauth {
            content = content.child(pane::field(
                tt("trackers.auth.client"),
                self.client.clone(),
                theme,
            ));
        }
        if matches!(auth, Password | EmailToken | Token | Oauth) {
            let secret = hint
                .map(|h| h.secret_label.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| match auth {
                    Oauth => tt("trackers.auth.clientSecret"),
                    Password => label(Password),
                    _ => label(Token),
                });
            content = content.child(pane::field(secret.to_owned(), self.secret.clone(), theme));
        }
        if let Some(hint) = hint.filter(|h| !h.help.is_empty()) {
            content = content.child(div().text_color(theme.muted).child(hint.help.clone()));
        }
        for (i, (option, field)) in self
            .provider
            .option_fields
            .iter()
            .zip(&self.options)
            .enumerate()
        {
            if option.allowed_values.is_empty() {
                content = content.child(pane::field(option.label.clone(), field.clone(), theme));
            } else {
                let mut choices = row().flex_wrap().gap(px(4.));
                for (n, value) in option.allowed_values.iter().enumerate() {
                    let value = value.clone();
                    choices = choices.child(
                        button(
                            (gpui::SharedString::from(format!("tracker-option-{i}")), n),
                            value.clone(),
                            theme,
                        )
                        .selected(field.read(cx).value() == value)
                        .on_click(cx.listener(
                            move |this, _, window, cx| {
                                if let Some(editor) = &this.editor {
                                    editor.options[i].update(cx, |input, cx| {
                                        input.set_value(value.clone(), window, cx)
                                    });
                                    this.edited(cx);
                                }
                            },
                        )),
                    );
                }
                content = content.child(pane::field(option.label.clone(), choices, theme));
            }
            if !option.help.is_empty() {
                content = content.child(div().text_color(theme.muted).child(option.help.clone()));
            }
        }
        if scope == TrackerConnectionScope::Admin {
            let label = tt("trackers.network.private");
            content = content.child(pane::setting(
                label,
                pane::switch(
                    "tracker-private",
                    label,
                    self.draft.allow_private_network,
                    theme,
                )
                .on_click(cx.listener(|this, _, _, cx| {
                    if let Some(editor) = &mut this.editor {
                        editor.draft.allow_private_network = !editor.draft.allow_private_network;
                        this.edited(cx);
                    }
                })),
                theme,
            ));
        }
        if let Some(message) = credential_notice(
            &self.draft,
            self.address.read(cx).value(),
            self.secret.read(cx).value(),
        ) {
            content = content.child(pane::error(message, theme));
        }
        let disabled = !self.valid(cx);
        content.child(
            row()
                .flex_wrap()
                .gap(px(6.))
                .child(
                    button("tracker-save", tt("common.action.save"), theme)
                        .primary()
                        .disabled(disabled)
                        .on_click(cx.listener(|this, _, _, cx| this.submit(false, cx))),
                )
                .when(auth != Oauth, |row| {
                    row.child(
                        button("tracker-test", tt("trackers.action.test"), theme)
                            .disabled(disabled)
                            .on_click(cx.listener(|this, _, _, cx| this.submit(true, cx))),
                    )
                })
                .child(
                    button("tracker-cancel", tt("common.action.cancel"), theme)
                        .on_click(cx.listener(|this, _, _, cx| this.reset(cx))),
                ),
        )
    }
}

impl Trackers {
    fn edited(&mut self, cx: &mut Context<Self>) {
        if !self.change.loading() {
            self.change.clear();
        }
        cx.notify();
    }

    fn submit(&mut self, testing: bool, cx: &mut Context<Self>) {
        let Some(editor) = self.editor.as_ref().filter(|editor| editor.valid(cx)) else {
            return;
        };
        let input = editor.request(cx);
        if !testing {
            self.save(input, cx);
        } else if !input.id.is_empty()
            && input.secret.is_none()
            && input.base_url == editor.draft.base_url
        {
            self.test(input.id, None, cx);
        } else {
            self.test(String::new(), Some(input), cx);
        }
    }
}
