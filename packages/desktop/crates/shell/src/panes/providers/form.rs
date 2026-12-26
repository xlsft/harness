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
        protocol: String,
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

fn personal_provider(
    data: &llm::ListPresetsResponse,
    protocol: &str,
    name: &str,
    url: &str,
    key: &str,
) -> Option<llm::CreateProviderRequest> {
    let protocol = data
        .protocols
        .iter()
        .find(|p| p.group == "llm" && p.id == protocol && !p.id.is_empty())?;
    Some(llm::CreateProviderRequest {
        scope: llm::ProviderScope::Personal as i32,
        group: protocol.group.clone(),
        r#type: protocol.id.clone(),
        display_name: name.trim().into(),
        base_url: url.trim().into(),
        api_key: key.into(),
        ..Default::default()
    })
}

impl Providers {
    pub(super) fn endpoint_label(&self) -> Option<&'static str> {
        match self.catalog.data()? {
            Catalog::Local(data) if !data.disabled_by_policy => Some(tt("Custom endpoint")),
            Catalog::Api(_) => Some(tt("Custom provider")),
            _ => None,
        }
    }

    fn load_protocols(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.presets.load_then(
            cx,
            |this| &mut this.presets,
            async move { service.list_presets(llm::ListPresetsRequest {}).await },
            |this, _| {
                if let Some(Form::Endpoint { protocol, .. }) = &mut this.form
                    && let Some(first) = this
                        .presets
                        .data()
                        .and_then(|data| data.protocols.iter().find(|p| p.group == "llm"))
                {
                    protocol.clone_from(&first.id);
                }
            },
        );
    }

    pub(super) fn add_endpoint(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy() || self.endpoint_label().is_none() {
            return;
        }
        let local = self.tab == Tab::Local;
        if !local {
            self.load_protocols(cx);
        }
        let url = cx.new(|cx| {
            let mut input = TextInput::single_line(
                if local {
                    "http://192.168.1.10:8000/v1"
                } else {
                    "https://api.example.com/v1"
                },
                window,
                cx,
            );
            if local {
                input.set_value("http://", window, cx);
            }
            input
        });
        self.form = Some(Form::Endpoint {
            protocol: String::new(),
            name: cx.new(|cx| TextInput::single_line(tt("Name"), window, cx)),
            key: cx.new(|cx| {
                TextInput::password(
                    if local {
                        tt("API key (optional, kept on this computer)")
                    } else {
                        tt("API key")
                    },
                    window,
                    cx,
                )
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
            Some(Form::Endpoint {
                name,
                url,
                key,
                protocol,
                ..
            }) if valid_endpoint(url.read(cx).value()) => {
                if self.tab == Tab::Api {
                    let Some(request) = self.presets.data().and_then(|data| {
                        personal_provider(
                            data,
                            protocol,
                            name.read(cx).value(),
                            url.read(cx).value(),
                            key.read(cx).value(),
                        )
                    }) else {
                        return;
                    };
                    self.mutate(async move { service.create_provider(request).await }, cx);
                    return;
                }
                if self.tab != Tab::Local || self.endpoint_label().is_none() {
                    return;
                }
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
            Form::Endpoint {
                name,
                url,
                key,
                protocol,
                ..
            } => {
                let local = self.tab == Tab::Local;
                let mut body = body.child(pane::section(
                    self.endpoint_label().unwrap_or_default(),
                    theme,
                ));
                if !local {
                    if let Some(error) = self.presets.error() {
                        return body.child(pane::retry(
                            error.to_owned(),
                            theme,
                            cx.listener(|this, _, _, cx| this.load_protocols(cx)),
                        ));
                    }
                    let Some(data) = self.presets.data() else {
                        return body.child(pane::loading(theme));
                    };
                    let protocols = data.protocols.iter().filter(|p| p.group == "llm");
                    let Some(current) = protocols.clone().find(|p| p.id == *protocol) else {
                        return body.child(pane::empty(
                            "server",
                            tt("No available providers match."),
                            "",
                            theme,
                        ));
                    };
                    let choices = protocols.map(|p| {
                        let id = p.id.clone();
                        harness_ui::menu_item(p.label.clone())
                            .selected(*protocol == id)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                if let Some(Form::Endpoint { protocol, .. }) = &mut this.form {
                                    protocol.clone_from(&id);
                                    cx.notify();
                                }
                            }))
                    });
                    body = body
                        .child(pane::setting(
                            tt("Protocol"),
                            pane::select_menu("protocol", current.label.clone(), theme)
                                .items(choices),
                            theme,
                        ))
                        .child(
                            div()
                                .text_color(theme.muted)
                                .child(tt("The server stores your personal API key.")),
                        );
                }
                (
                    body.child(pane::field(tt("Name"), name.clone(), theme))
                        .child(pane::field(tt("Base URL"), url.clone(), theme))
                        .child(pane::field(tt("API key"), key.clone(), theme)),
                    if local { tt("Add") } else { tt("Add provider") },
                    valid_endpoint(url.read(cx).value()),
                )
            }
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
    use super::*;

    #[test]
    fn only_offered_llm_protocols_can_create_personal_providers() {
        let data = llm::ListPresetsResponse {
            protocols: vec![
                llm::ProviderProtocol {
                    id: "speech".into(),
                    group: "audio".into(),
                    ..Default::default()
                },
                llm::ProviderProtocol {
                    id: "custom".into(),
                    group: "llm".into(),
                    ..Default::default()
                },
            ],
            ..Default::default()
        };
        let create = |protocol| {
            personal_provider(
                &data,
                protocol,
                " My endpoint ",
                " https://example.org/v1 ",
                "",
            )
        };
        assert!(create("speech").is_none());
        assert!(create("unknown").is_none());
        let request = create("custom").unwrap();
        assert_eq!(request.scope(), llm::ProviderScope::Personal);
        assert_eq!(request.display_name, "My endpoint");
        assert_eq!(request.base_url, "https://example.org/v1");
        assert!(!request.allow_private_network);
    }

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
