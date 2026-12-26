use super::*;
use harness_input::Confirmation;

#[derive(Clone)]
pub(super) enum Change {
    Endpoint,
    Model(String),
    Toggle(bool),
    Provider,
}

impl Change {
    fn warning(&self) -> &'static str {
        match self {
            Self::Endpoint => tt("This removes the local endpoint."),
            Self::Model(_) => tt("This removes the model from this device."),
            Self::Provider => tt("This removes the provider and its models."),
            Self::Toggle(enabled) => {
                if *enabled {
                    tt("Enable provider")
                } else {
                    tt("Disable provider")
                }
            }
        }
    }
}

pub(super) enum Form {
    Endpoint {
        name: Entity<TextInput>,
        url: Entity<TextInput>,
        key: Entity<TextInput>,
        _watch: Subscription,
    },
    Confirm {
        change: Change,
        confirmation: Confirmation,
    },
}

fn valid_endpoint(url: &str) -> bool {
    let Some((scheme, address)) = url.trim().split_once("://") else {
        return false;
    };
    matches!(scheme, "http" | "https")
        && !address.chars().any(char::is_whitespace)
        && address
            .split(['/', '?', '#'])
            .next()
            .is_some_and(|host| !host.is_empty() && !host.contains('@'))
}

impl Providers {
    pub(super) fn add_local(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy()
            || !matches!(self.catalog.data(),Some(Catalog::Local(data)) if !data.disabled_by_policy)
        {
            return;
        }
        let url = cx.new(|cx| {
            let mut input = TextInput::single_line("http://192.168.1.10:8000/v1", window, cx);
            input.set_value("http://", window, cx);
            input
        });
        self.form = Some(Form::Endpoint {
            name: cx.new(|cx| TextInput::single_line(tt("Name"), window, cx)),
            key: cx.new(|cx| {
                TextInput::password(tt("API key (optional, kept on this computer)"), window, cx)
            }),
            _watch: cx.subscribe(&url, |_, _, _: &Changed, cx| cx.notify()),
            url,
        });
        cx.notify();
    }

    pub(super) fn confirm(
        &mut self,
        target: String,
        change: Change,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.busy() || target.is_empty() {
            return;
        }
        self.form = Some(Form::Confirm {
            change,
            confirmation: Confirmation::new(target, window, cx),
        });
        cx.notify();
    }

    fn submit(&mut self, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        let service = self.ctx.service.clone();
        match &self.form {
            Some(Form::Endpoint { name, url, key, .. }) if valid_endpoint(url.read(cx).value()) => {
                let request = agent::AddLocalProviderRequest {
                    kind: agent::LocalProviderKind::Custom as i32,
                    base_url: url.read(cx).value().trim().into(),
                    name: name.read(cx).value().trim().into(),
                    api_key: key.read(cx).value().trim().into(),
                    ..Default::default()
                };
                self.mutate(async move { service.add_local_provider(request).await }, cx);
            }
            Some(Form::Confirm {
                confirmation,
                change,
            }) if confirmation.valid(cx) => {
                let Some(id) = self.selected.clone() else {
                    return;
                };
                match change {
                    Change::Endpoint => {
                        let request = agent::RemoveLocalProviderRequest { id };
                        self.mutate(
                            async move { service.remove_local_provider(request).await },
                            cx,
                        );
                    }
                    Change::Model(name) => {
                        let request = agent::DeleteOllamaModelRequest {
                            provider_id: id,
                            model: name.clone(),
                        };
                        self.mutate(
                            async move { service.delete_ollama_model(request).await },
                            cx,
                        );
                    }
                    Change::Toggle(enabled) => {
                        let request = llm::UpdateProviderRequest {
                            id,
                            enabled: Some(*enabled),
                            ..Default::default()
                        };
                        self.mutate(async move { service.update_provider(request).await }, cx);
                    }
                    Change::Provider => {
                        let request = llm::DeleteProviderRequest {
                            id,
                            ..Default::default()
                        };
                        self.mutate(async move { service.delete_provider(request).await }, cx);
                    }
                }
            }
            _ => {}
        }
    }

    pub(super) fn render_form(
        &self,
        form: &Form,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let body = pane::body("provider-form", theme).gap(px(12.));
        if self.save.loading() {
            return body.child(pane::loading(theme));
        }
        let (body, label, enabled) = match form {
            Form::Endpoint { name, url, key, .. } => (
                body.child(pane::section(tt("Custom endpoint"), theme))
                    .child(pane::field(tt("Name"), name.clone(), theme))
                    .child(pane::field(tt("Base URL"), url.clone(), theme))
                    .child(pane::field(tt("API key"), key.clone(), theme)),
                tt("Add"),
                valid_endpoint(url.read(cx).value()),
            ),
            Form::Confirm {
                confirmation,
                change,
            } => (
                body.child(div().text_color(theme.warn).child(change.warning()))
                    .child(confirmation.field(theme)),
                tt("Confirm"),
                confirmation.valid(cx),
            ),
        };
        body.child(
            row()
                .justify_end()
                .gap(px(8.))
                .child(button("cancel", tt("Cancel"), theme).on_click(cx.listener(
                    |this, _, _, cx| {
                        this.form = None;
                        this.save.clear();
                        cx.notify();
                    },
                )))
                .child(
                    button("submit", label, theme)
                        .primary()
                        .disabled(!enabled)
                        .on_click(cx.listener(|this, _, _, cx| this.submit(cx))),
                ),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::valid_endpoint;

    #[test]
    fn local_endpoint_requires_an_http_host_without_embedded_credentials() {
        for value in [
            "http://localhost:8000/v1",
            " https://example.org/v1 ",
            "http://[::1]:11434",
        ] {
            assert!(valid_endpoint(value));
        }
        for value in [
            "file:///tmp/model",
            "https://",
            "https:///v1",
            "http://a b",
            "https://foo@example.org",
        ] {
            assert!(!valid_endpoint(value));
        }
    }
}
