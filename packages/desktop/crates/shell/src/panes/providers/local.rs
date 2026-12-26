use super::*;

fn details(model: &agent::LocalModel) -> String {
    let mut parts = vec![];
    for value in [&model.parameter_size, &model.quantization] {
        if !value.is_empty() {
            parts.push(value.clone());
        }
    }
    if model.size_bytes >= 1_000_000_000 {
        parts.push(format!("{:.1} GB", model.size_bytes as f64 / 1e9));
    } else if model.size_bytes > 0 {
        parts.push(format!(
            "{} MB",
            (model.size_bytes as f64 / 1e6).round().max(1.)
        ));
    }
    if model.context_window >= 1000 {
        parts.push(format_tt(
            "providers.model.contextThousands",
            &[&((model.context_window as f64 / 1e3).round())],
        ));
    }
    if model.tools == Some(false) {
        parts.push(tt("providers.model.noToolSupport").into());
    }
    if model.vision == Some(true) {
        parts.push(tt("providers.model.vision").into());
    }
    if model.thinking == Some(true) {
        parts.push(tt("providers.model.thinking").into());
    }
    parts.join(" · ")
}

impl Providers {
    fn toggle_local(&mut self, enabled: bool, cx: &mut Context<Self>) {
        let Some(id) = self.selected.clone() else {
            return;
        };
        let service = self.ctx.service.clone();
        let request = agent::UpdateLocalProviderRequest {
            id,
            enabled: Some(enabled),
            ..Default::default()
        };
        self.mutate(
            async move { service.update_local_provider(request).await },
            cx,
        );
    }

    pub(super) fn local(
        &self,
        mut body: Stateful<Div>,
        provider: &agent::LocalProvider,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let enabled = provider.enabled;
        let status = if !enabled {
            tt("providers.local.off")
        } else if provider.reachable {
            tt("process.status.running")
        } else {
            tt("providers.local.stopped")
        };
        body = body
            .child(
                Self::header("server", &provider.name, &provider.base_url, theme).child(
                    pane::switch(
                        "enabled",
                        format_tt("providers.model.select", &[&provider.name]),
                        enabled,
                        theme,
                    )
                    .disabled(self.busy())
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.toggle_local(!enabled, cx);
                    })),
                ),
            )
            .child(pane::section(status, theme).child(provider.version.clone()));
        if !provider.reachable && enabled {
            body = body.child(
                div()
                    .text_color(theme.muted)
                    .child(format_tt("providers.local.startHint", &[&provider.name])),
            );
        }
        if enabled {
            for (index, model) in provider.models.iter().enumerate() {
                let name = if model.display_name.is_empty() {
                    &model.name
                } else {
                    &model.display_name
                };
                let mut item = self.model(name, details(model), theme);
                if provider.kind() == agent::LocalProviderKind::Ollama {
                    let target = name.clone();
                    let name = model.name.clone();
                    item = item.child(
                        icon_button(
                            ("delete-model", index),
                            "trash",
                            tt("common.action.delete"),
                            theme,
                        )
                        .disabled(self.busy())
                        .color(theme.bad)
                        .on_click(cx.listener(
                            move |this, _, window, cx| {
                                this.confirm(
                                    target.clone(),
                                    Change::Model(name.clone()),
                                    window,
                                    cx,
                                )
                            },
                        )),
                    );
                }
                body = body.child(item);
            }
        }
        if provider.kind() == agent::LocalProviderKind::Ollama
            && provider.enabled
            && provider.reachable
        {
            body = body.child(
                button("pull-model", tt("providers.action.pull"), theme)
                    .disabled(self.busy())
                    .on_click(cx.listener(|this, _, window, cx| this.start_pull(window, cx))),
            );
        }
        if !provider.builtin {
            let name = if provider.name.is_empty() {
                provider.base_url.clone()
            } else {
                provider.name.clone()
            };
            body = body.child(self.remove(name, Change::Endpoint, theme, cx));
        }
        body
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn model_details_distinguish_unspecified_capabilities_from_unsupported_tools() {
        let mut model = agent::LocalModel::default();
        assert!(details(&model).is_empty());
        model.parameter_size = "8B".into();
        model.quantization = "Q4".into();
        model.size_bytes = 4_610_000_000;
        model.context_window = 32768;
        model.tools = Some(false);
        model.vision = Some(true);
        model.thinking = Some(false);
        assert_eq!(
            details(&model),
            "8B · Q4 · 4.6 GB · 33k context · no tools · vision"
        );
    }
}
