//! Provider secrets are write-only. The catalog carries hints and stable key identifiers.
use super::*;

#[derive(Clone)]
pub(super) enum Target {
    Subscription,
    Primary,
    Add,
    Replace(String),
}

fn can_edit(
    provider: &llm::Provider,
    preset: Option<&llm::ProviderPreset>,
    target: &Target,
) -> bool {
    if !provider.editable {
        return false;
    }
    match target {
        Target::Subscription => false,
        Target::Add => provider.preset_id.is_empty() || preset.is_some_and(|p| p.cloud.is_empty()),
        Target::Primary => preset.is_some_and(|p| {
            !p.cloud.is_empty()
                || provider.api_key_hint.is_empty()
                || !provider
                    .credentials
                    .iter()
                    .any(|key| key.hint == provider.api_key_hint)
        }),
        Target::Replace(id) => provider.credentials.iter().any(|key| key.id == *id),
    }
}

impl Providers {
    pub(super) fn provider(&self) -> Option<&llm::Provider> {
        let Catalog::Api(data) = self.catalog.data()? else {
            return None;
        };
        let id = self.selected.as_deref()?;
        data.providers
            .iter()
            .find(|p| p.id == id && p.group == self.group())
    }

    fn preset(&self, provider: &llm::Provider) -> Option<&llm::ProviderPreset> {
        self.presets
            .data()?
            .presets
            .iter()
            .find(|p| p.group == self.group() && p.id == provider.preset_id)
    }

    pub(super) fn save_secret(
        &mut self,
        target: Target,
        secret: String,
        label: String,
        cx: &mut Context<Self>,
    ) {
        if matches!(target, Target::Subscription) {
            return self.connect(Some(secret), cx);
        }
        let Some(provider) = self
            .provider()
            .filter(|p| can_edit(p, self.preset(p), &target))
        else {
            return;
        };
        let service = self.ctx.service.clone();
        let provider_id = provider.id.clone();
        match target {
            Target::Primary => {
                let request = llm::UpdateProviderRequest {
                    id: provider_id,
                    api_key: Some(secret),
                    ..Default::default()
                };
                self.mutate(async move { service.update_provider(request).await }, cx);
            }
            Target::Add => {
                let request = llm::AddProviderCredentialRequest {
                    provider_id,
                    api_key: secret,
                    label,
                };
                self.mutate(
                    async move { service.add_provider_credential(request).await },
                    cx,
                );
            }
            Target::Replace(credential_id) => {
                let request = llm::UpdateProviderCredentialRequest {
                    provider_id,
                    credential_id,
                    api_key: Some(secret),
                    ..Default::default()
                };
                self.mutate(
                    async move { service.update_provider_credential(request).await },
                    cx,
                );
            }
            Target::Subscription => {}
        }
    }

    fn toggle_key(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some(provider) = self.provider().filter(|p| p.editable) else {
            return;
        };
        let Some(key) = provider.credentials.iter().find(|key| key.id == id) else {
            return;
        };
        let request = llm::UpdateProviderCredentialRequest {
            provider_id: provider.id.clone(),
            credential_id: key.id.clone(),
            enabled: Some(!key.enabled),
            ..Default::default()
        };
        let service = self.ctx.service.clone();
        self.mutate(
            async move { service.update_provider_credential(request).await },
            cx,
        );
    }

    pub(super) fn credentials(
        &self,
        mut body: Stateful<Div>,
        provider: &llm::Provider,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        if !provider.editable && provider.credentials.is_empty() {
            return body;
        }
        let preset = self.preset(provider);
        let mut bar = pane::section(tt("providers.keys.title"), theme);
        if can_edit(provider, preset, &Target::Primary) {
            bar = bar.child(
                button(
                    "primary-key",
                    if provider.api_key_set {
                        tt("providers.keys.replace")
                    } else {
                        tt("providers.keys.set")
                    },
                    theme,
                )
                .disabled(self.busy())
                .on_click(
                    cx.listener(|this, _, window, cx| this.secret(Target::Primary, window, cx)),
                ),
            );
        }
        if can_edit(provider, preset, &Target::Add) {
            bar = bar.child(
                button("add-key", tt("providers.keys.add"), theme)
                    .disabled(self.busy())
                    .on_click(
                        cx.listener(|this, _, window, cx| this.secret(Target::Add, window, cx)),
                    ),
            );
        }
        body = body.child(bar);
        if provider.editable
            && !provider.preset_id.is_empty()
            && let Some(error) = self.presets.error()
        {
            body = body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load_protocols(cx)),
            ));
        }
        if provider.group == "llm" && preset.is_none_or(|p| p.cloud.is_empty()) {
            body = body.child(
                div()
                    .text_color(theme.muted)
                    .child(tt("providers.keys.routing")),
            );
        }
        for (index, key) in provider.credentials.iter().enumerate() {
            let name = if key.label.is_empty() {
                format_tt("providers.keys.number", &[&(index + 1).to_string()])
            } else {
                key.label.clone()
            };
            let mut line =
                row()
                    .gap(px(8.))
                    .child(pane::caption(name.clone(), key.hint.clone(), theme));
            if provider.editable {
                let toggle = key.id.clone();
                let replace = Target::Replace(key.id.clone());
                let remove = Change::Credential {
                    credential_id: key.id.clone(),
                    global: provider.scope() == llm::ProviderScope::Global,
                };
                line = line
                    .child(
                        pane::switch(("toggle-key", index), name.clone(), key.enabled, theme)
                            .disabled(self.busy())
                            .on_click(
                                cx.listener(move |this, _, _, cx| this.toggle_key(&toggle, cx)),
                            ),
                    )
                    .child(
                        icon_button(
                            ("replace-key", index),
                            "edit",
                            tt("providers.keys.replace"),
                            theme,
                        )
                        .disabled(self.busy())
                        .on_click(cx.listener(
                            move |this, _, window, cx| this.secret(replace.clone(), window, cx),
                        )),
                    )
                    .child(
                        icon_button(
                            ("remove-key", index),
                            "trash",
                            tt("common.action.delete"),
                            theme,
                        )
                        .disabled(self.busy())
                        .on_click(cx.listener(
                            move |this, _, window, cx| {
                                this.confirm(name.clone(), remove.clone(), window, cx)
                            },
                        )),
                    );
            } else {
                line = line.child(if key.enabled {
                    tt("common.status.enabled")
                } else {
                    tt("common.status.disabled")
                });
            }
            body = body.child(line);
        }
        body
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn cloud_keys_are_not_added_to_an_arbitrary_pool() {
        let mut provider = llm::Provider {
            editable: true,
            preset_id: "cloud".into(),
            ..Default::default()
        };
        let preset = llm::ProviderPreset {
            cloud: "cloud".into(),
            ..Default::default()
        };
        assert!(!can_edit(&provider, None, &Target::Add));
        assert!(!can_edit(&provider, Some(&preset), &Target::Add));
        assert!(can_edit(&provider, Some(&preset), &Target::Primary));
        provider.editable = false;
        assert!(!can_edit(&provider, Some(&preset), &Target::Primary));
    }
}
