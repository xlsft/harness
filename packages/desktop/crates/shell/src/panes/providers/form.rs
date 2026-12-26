use super::*;
use harness_input::{Confirmation, Placeholder};

#[derive(Clone)]
pub(super) enum Change {
    Disconnect,
    RemoteModel { model_id: String, global: bool },
    Credential { credential_id: String, global: bool },
    Uninstall,
    Endpoint,
    Model(String),
    Toggle(bool),
    Provider,
}

impl Change {
    fn warning(&self) -> &'static str {
        match self {
            Self::Uninstall => tt("providers.acp.removeWarning"),
            Self::Credential { global, .. } => {
                if *global {
                    tt("providers.keys.globalWarning")
                } else {
                    tt("providers.keys.warning")
                }
            }
            Self::RemoteModel { global, .. } => {
                if *global {
                    tt("providers.discovery.globalRemove")
                } else {
                    tt("providers.discovery.remove")
                }
            }
            Self::Disconnect => tt("providers.subscription.disconnectNotice"),
            Self::Endpoint => tt("providers.remove.endpointWarning"),
            Self::Model(_) => tt("providers.remove.localModelWarning"),
            Self::Provider => tt("providers.remove.providerWarning"),
            Self::Toggle(enabled) => {
                if *enabled {
                    tt("providers.action.enable")
                } else {
                    tt("providers.action.disable")
                }
            }
        }
    }
}

pub(super) enum Form {
    Preset(preset::PresetForm),
    Secret {
        target: Target,
        label: Option<Entity<TextInput>>,
        input: Entity<TextInput>,
        _watch: Subscription,
    },
    Pull {
        input: Entity<TextInput>,
        _watch: Subscription,
    },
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

fn personal_provider(
    data: Option<&llm::ListPresetsResponse>,
    group: &str,
    protocol: &str,
    name: &str,
    url: &str,
    key: &str,
) -> Option<llm::CreateProviderRequest> {
    let protocol = match group {
        "search" => "searxng",
        "image" | "llm" => {
            &data?
                .protocols
                .iter()
                .find(|p| p.group == group && p.id == protocol && !p.id.is_empty())?
                .id
        }
        _ => return None,
    };
    Some(llm::CreateProviderRequest {
        scope: llm::ProviderScope::Personal as i32,
        group: group.into(),
        r#type: protocol.into(),
        display_name: name.trim().into(),
        base_url: url.trim().into(),
        api_key: if group == "search" {
            String::new()
        } else {
            key.into()
        },
        ..Default::default()
    })
}

impl Providers {
    pub(super) fn endpoint_label(&self) -> Option<&'static str> {
        match self.catalog.data()? {
            Catalog::Local(data) if !data.disabled_by_policy => {
                Some(tt("providers.endpoint.custom"))
            }
            Catalog::Api(_) => Some(tt("providers.type.custom")),
            _ => None,
        }
    }

    pub(super) fn load_protocols(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.presets.load_then(
            cx,
            |this| &mut this.presets,
            async move { service.list_presets(llm::ListPresetsRequest {}).await },
            |this, _| {
                let group = this.group();
                if let Some(Form::Endpoint { protocol, .. }) = &mut this.form
                    && let Some(first) = this
                        .presets
                        .data()
                        .and_then(|data| data.protocols.iter().find(|p| p.group == group))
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
        if !local && self.group() != "search" {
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
            name: cx.new(|cx| {
                TextInput::single_line(
                    Placeholder::Localized(|| tt("common.field.name")),
                    window,
                    cx,
                )
            }),
            key: cx.new(|cx| {
                TextInput::password(
                    if local {
                        Placeholder::Localized(|| tt("providers.form.localApiKeyHint"))
                    } else {
                        Placeholder::Localized(|| tt("providers.form.apiKey"))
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

    pub(super) fn secret(&mut self, target: Target, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        let input = cx.new(|cx| {
            TextInput::password(
                Placeholder::Localized(|| tt("providers.form.apiKey")),
                window,
                cx,
            )
        });
        self.form = Some(Form::Secret {
            label: matches!(&target, Target::Add).then(|| {
                cx.new(|cx| {
                    TextInput::single_line(
                        Placeholder::Localized(|| tt("common.field.name")),
                        window,
                        cx,
                    )
                })
            }),
            target,
            _watch: cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify()),
            input,
        });
        cx.notify();
    }

    pub(super) fn cancel_transfer(
        &self,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> harness_ui::Button {
        button("cancel-transfer", tt("common.action.cancel"), theme).on_click(cx.listener(
            |this, _, _, cx| {
                this.save.clear();
                this.form = None;
                this.plans.authorization = None;
                this.load(true, cx);
            },
        ))
    }

    fn submit(&mut self, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        let service = self.ctx.service.clone();
        match &self.form {
            Some(Form::Preset(draft)) => {
                if let Some(request) = draft.request(self, cx) {
                    self.mutate(async move { service.create_provider(request).await }, cx);
                }
            }
            Some(Form::Secret {
                input,
                target,
                label,
                ..
            }) if !input.read(cx).composing() && !input.read(cx).value().trim().is_empty() => {
                self.save_secret(
                    target.clone(),
                    input.read(cx).value().trim().into(),
                    label
                        .as_ref()
                        .map(|value| value.read(cx).value().trim().to_owned())
                        .unwrap_or_default(),
                    cx,
                );
            }

            Some(Form::Pull { input, .. }) => {
                self.pull(input.read(cx).value().trim().into(), cx);
            }
            Some(Form::Endpoint {
                name,
                url,
                key,
                protocol,
                ..
            }) if harness_links::browser_address(url.read(cx).value().trim()) => {
                if self.tab == Tab::Api {
                    let Some(request) = personal_provider(
                        self.presets.data(),
                        self.group(),
                        protocol,
                        name.read(cx).value(),
                        url.read(cx).value(),
                        key.read(cx).value(),
                    ) else {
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
                    Change::Uninstall => self.uninstall(cx),
                    Change::Credential { credential_id, .. } => {
                        if !self.provider().is_some_and(|p| {
                            p.editable && p.credentials.iter().any(|key| key.id == *credential_id)
                        }) {
                            return;
                        }
                        let request = llm::DeleteProviderCredentialRequest {
                            provider_id: id,
                            credential_id: credential_id.clone(),
                        };
                        self.mutate(
                            async move { service.delete_provider_credential(request).await },
                            cx,
                        );
                    }
                    Change::RemoteModel { model_id, .. } => {
                        if !self.provider().is_some_and(|p| {
                            p.editable && p.models.iter().any(|model| model.id == *model_id)
                        }) {
                            return;
                        }
                        let request = llm::RemoveModelRequest {
                            model_id: model_id.clone(),
                        };
                        self.mutate(async move { service.remove_model(request).await }, cx);
                    }
                    Change::Disconnect => self.disconnect(cx),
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
            if let Form::Pull { input, .. } = form {
                return body.child(self.transfer_status(
                    input.read(cx).value().to_owned(),
                    theme,
                    cx,
                ));
            }
            return body.child(pane::loading(theme));
        }
        let (body, label, enabled) = match form {
            Form::Preset(draft) => self.preset_fields(body, draft, theme, cx),
            Form::Secret {
                input,
                target,
                label,
                ..
            } => (
                body.child(pane::section(
                    if matches!(target, Target::Subscription) {
                        tt("extensions.scope.device")
                    } else {
                        tt("providers.keys.title")
                    },
                    theme,
                ))
                .when_some(label.clone(), |body, label| {
                    body.child(pane::field(tt("common.field.name"), label, theme))
                })
                .child(pane::field(
                    tt("providers.form.apiKey"),
                    input.clone(),
                    theme,
                )),
                tt("common.action.save"),
                !input.read(cx).composing() && !input.read(cx).value().trim().is_empty(),
            ),
            Form::Pull { input, .. } => (
                body.child(pane::field(
                    tt("providers.pull.modelLabel"),
                    input.clone(),
                    theme,
                )),
                tt("providers.action.pull"),
                !input.read(cx).value().trim().is_empty(),
            ),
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
                if !local && self.group() != "search" {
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
                    let protocols = data.protocols.iter().filter(|p| p.group == self.group());
                    let Some(current) = protocols.clone().find(|p| p.id == *protocol) else {
                        return body.child(pane::empty(
                            "server",
                            tt("providers.search.noMatches"),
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
                            tt("providers.connection.protocol"),
                            pane::select_menu("protocol", current.label.clone(), theme)
                                .items(choices),
                            theme,
                        ))
                        .child(
                            div()
                                .text_color(theme.muted)
                                .child(tt("providers.credentials.storageNotice")),
                        );
                }
                (
                    body.child(pane::field(tt("common.field.name"), name.clone(), theme))
                        .child(pane::field(
                            tt("providers.form.baseUrl"),
                            url.clone(),
                            theme,
                        ))
                        .when(self.group() != "search", |body| {
                            body.child(pane::field(tt("providers.form.apiKey"), key.clone(), theme))
                        }),
                    if local {
                        tt("common.action.add")
                    } else {
                        tt("speech.providers.add")
                    },
                    harness_links::browser_address(url.read(cx).value().trim()),
                )
            }
            Form::Confirm {
                confirmation,
                change,
            } => (
                body.child(div().text_color(theme.warn).child(change.warning()))
                    .child(confirmation.field(theme)),
                tt("common.action.confirm"),
                confirmation.valid(cx),
            ),
        };
        body.child(
            row()
                .justify_end()
                .gap(px(8.))
                .child(
                    button("cancel", tt("common.action.cancel"), theme).on_click(cx.listener(
                        |this, _, _, cx| {
                            this.form = None;
                            this.save.clear();
                            cx.notify();
                        },
                    )),
                )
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
    fn custom_protocols_are_scoped_to_the_requested_group() {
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
                Some(&data),
                "llm",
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
        assert!(personal_provider(Some(&data), "image", "custom", "", "", "").is_none());
        let search = personal_provider(
            None,
            "search",
            "custom",
            "",
            "https://example.org",
            "unused",
        )
        .unwrap();
        assert_eq!(search.r#type, "searxng");
        assert!(search.api_key.is_empty());
        assert_eq!(search.group, "search");
    }
}
