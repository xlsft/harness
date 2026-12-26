use super::*;

fn can_remove(provider: &llm::Provider) -> bool {
    provider.editable
        && (provider.scope() == llm::ProviderScope::Personal
            || (provider.scope() == llm::ProviderScope::Global && provider.models.is_empty()))
}

impl Providers {
    pub(super) fn remote(
        &self,
        mut body: Stateful<Div>,
        provider: &llm::Provider,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let target = provider.display_name.clone();
        let mut header = Self::header("box", &target, &provider.base_url, theme);
        if provider.editable {
            let enabled = !provider.enabled;
            header = header.child(
                pane::switch(
                    "enabled",
                    format_tt("providers.model.select", &[&target]),
                    provider.enabled,
                    theme,
                )
                .disabled(self.busy())
                .on_click(cx.listener(move |this, _, window, cx| {
                    this.confirm(target.clone(), Change::Toggle(enabled), window, cx)
                })),
            );
        }
        body = body.child(header).child(
            pane::section(
                if provider.scope() == llm::ProviderScope::Global {
                    tt("providers.scope.global")
                } else {
                    tt("common.visibility.private")
                },
                theme,
            )
            .child(provider.r#type.clone())
            .child(provider.api_key_hint.clone()),
        );
        body = self.credentials(body, provider, theme, cx);
        body = self.discovery(body, provider, theme, cx);
        for (index, model) in provider.models.iter().enumerate() {
            let name = if model.display_name.is_empty() {
                &model.id
            } else {
                &model.display_name
            };
            let mut line =
                self.model(name, model.upstream_model.clone(), theme)
                    .child(if model.enabled {
                        tt("common.status.enabled")
                    } else {
                        tt("common.status.disabled")
                    });
            if provider.editable {
                let target = name.clone();
                let change = Change::RemoteModel {
                    model_id: model.id.clone(),
                    global: provider.scope() == llm::ProviderScope::Global,
                };
                line = line.child(
                    icon_button(
                        ("remove-model", index),
                        "trash",
                        tt("common.action.remove"),
                        theme,
                    )
                    .disabled(self.busy())
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.confirm(target.clone(), change.clone(), window, cx)
                    })),
                );
            }
            body = body.child(line);
        }
        if can_remove(provider) {
            let target = provider.display_name.clone();
            body = body.child(self.remove(target, Change::Provider, theme, cx));
        }
        body
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn global_models_cannot_be_discarded_by_simple_provider_removal() {
        let mut p = llm::Provider {
            scope: llm::ProviderScope::Global as i32,
            ..Default::default()
        };
        assert!(!can_remove(&p));
        p.editable = true;
        assert!(can_remove(&p));
        p.models.push(llm::ProviderModel::default());
        assert!(!can_remove(&p));
        p.scope = llm::ProviderScope::Personal as i32;
        assert!(can_remove(&p));
    }
}
