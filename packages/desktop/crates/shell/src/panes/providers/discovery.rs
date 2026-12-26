//! Discovery is scoped to the selected provider. Saved aliases remain individual removal targets.
use super::*;
use std::collections::HashSet;

const FILTER_THRESHOLD: usize = 10;
const RESULT_LIMIT: usize = 80;

#[derive(Default)]
pub(super) struct Discovery {
    test: Resource<llm::TestProviderResponse>,
    candidates: Resource<llm::DiscoverModelsResponse>,
    fields: Option<(Entity<TextInput>, Entity<TextInput>, [Subscription; 2])>,
}

fn addition(
    provider: &llm::Provider,
    upstream: &str,
    offer: Option<&llm::ModelCandidate>,
) -> Option<llm::AddModelRequest> {
    let upstream = upstream.trim();
    if upstream.is_empty()
        || !provider.editable
        || provider
            .models
            .iter()
            .any(|model| model.upstream_model == upstream)
    {
        return None;
    }
    let mut request = llm::AddModelRequest {
        provider_id: provider.id.clone(),
        upstream_model: upstream.into(),
        ..Default::default()
    };
    if let Some(model) = offer.filter(|model| model.upstream_model == upstream) {
        if model.display_name != upstream {
            request.display_name.clone_from(&model.display_name);
        }
        request.context_window = model.context_window;
        request.max_output_tokens = model.max_output_tokens;
    }
    Some(request)
}

impl Providers {
    fn test_provider(&mut self, cx: &mut Context<Self>) {
        let Some(provider) = self.provider().filter(|p| p.editable) else {
            return;
        };
        let request = llm::TestProviderRequest {
            provider_id: provider.id.clone(),
        };
        let service = self.ctx.service.clone();
        self.discovery
            .test
            .load(cx, |this| &mut this.discovery.test, async move {
                service.test_provider(request).await
            });
    }

    fn discover(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(provider) = self.provider().filter(|p| p.editable) else {
            return;
        };
        let request = llm::DiscoverModelsRequest {
            provider_id: provider.id.clone(),
        };
        if self.discovery.fields.is_none() {
            let filter = cx.new(|cx| {
                TextInput::single_line(
                    Placeholder::Localized(|| tt("providers.discovery.filter")),
                    window,
                    cx,
                )
            });
            let manual = cx.new(|cx| {
                TextInput::single_line(
                    Placeholder::Localized(|| tt("providers.discovery.manual")),
                    window,
                    cx,
                )
            });
            let subscriptions = [&filter, &manual]
                .map(|input| cx.subscribe(input, |_, _, _: &Changed, cx| cx.notify()));
            self.discovery.fields = Some((filter, manual, subscriptions));
        }
        let service = self.ctx.service.clone();
        self.discovery
            .candidates
            .load(cx, |this| &mut this.discovery.candidates, async move {
                service.discover_models(request).await
            });
    }

    fn add_model(&mut self, id: &str, cx: &mut Context<Self>) {
        let Some(provider) = self.provider() else {
            return;
        };
        let candidate = self
            .discovery
            .candidates
            .data()
            .and_then(|data| data.models.iter().find(|model| model.upstream_model == id));
        let Some(request) = addition(provider, id, candidate) else {
            return;
        };
        let service = self.ctx.service.clone();
        self.mutate(async move { service.add_model(request).await }, cx);
    }

    pub(super) fn discovery(
        &self,
        mut body: Stateful<Div>,
        provider: &llm::Provider,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        if !provider.editable {
            return body;
        }
        let discovery = &self.discovery;
        let testing = discovery.test.loading();
        let loading = discovery.candidates.loading();
        body = body.child(
            row()
                .gap(px(8.))
                .child(
                    button("test-provider", tt("providers.discovery.test"), theme)
                        .disabled(self.busy() || testing)
                        .on_click(cx.listener(|this, _, _, cx| this.test_provider(cx))),
                )
                .when(provider.group == "llm", |row| {
                    row.child(
                        button("discover-models", tt("providers.discovery.list"), theme)
                            .disabled(self.busy() || loading)
                            .on_click(cx.listener(|this, _, window, cx| this.discover(window, cx))),
                    )
                }),
        );
        if loading || testing {
            body = body.child(pane::loading(theme));
        }
        for error in [discovery.test.error(), discovery.candidates.error()]
            .into_iter()
            .flatten()
        {
            body = body.child(pane::error(error.to_owned(), theme));
        }
        if let Some(test) = discovery.test.data() {
            body = body.child(
                div()
                    .text_color(if test.ok { theme.muted } else { theme.bad })
                    .child(test.message.clone()),
            );
        }
        let Some((filter, manual, _)) = &discovery.fields else {
            return body;
        };
        let enabled = provider
            .models
            .iter()
            .map(|m| m.upstream_model.as_str())
            .collect::<HashSet<_>>();
        let input = manual.read(cx);
        let id = input.value().trim().to_owned();
        let invalid = input.composing() || id.is_empty() || enabled.contains(id.as_str());
        body = body.child(
            row()
                .gap(px(8.))
                .child(div().flex_1().child(manual.clone()))
                .child(
                    button("add-manual", tt("common.action.add"), theme)
                        .disabled(invalid || self.busy())
                        .on_click(cx.listener(move |this, _, _, cx| this.add_model(&id, cx))),
                ),
        );
        let Some(offers) = discovery.candidates.data() else {
            return body;
        };
        let mut query = String::new();
        if offers.models.len() > FILTER_THRESHOLD {
            query = filter.read(cx).value().trim().to_lowercase();
            body = body.child(filter.clone());
        }
        for (index, model) in offers
            .models
            .iter()
            .filter(|m| {
                !enabled.contains(m.upstream_model.as_str())
                    && (m.upstream_model.to_lowercase().contains(&query)
                        || m.display_name.to_lowercase().contains(&query))
            })
            .take(RESULT_LIMIT)
            .enumerate()
        {
            let id = model.upstream_model.clone();
            let name = if model.display_name.is_empty() {
                &id
            } else {
                &model.display_name
            };
            body = body.child(
                self.model(name, id.clone(), theme).child(
                    icon_button(("add-model", index), "plus", tt("common.action.add"), theme)
                        .disabled(self.busy())
                        .on_click(cx.listener(move |this, _, _, cx| this.add_model(&id, cx))),
                ),
            );
        }
        body
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn manual_entries_and_discovery_share_duplicate_and_permission_checks() {
        let mut provider = llm::Provider::default();
        assert!(addition(&provider, "a", None).is_none());
        provider.editable = true;
        let offer = llm::ModelCandidate {
            upstream_model: "a".into(),
            context_window: 32000,
            ..Default::default()
        };
        assert_eq!(
            addition(&provider, " a ", Some(&offer))
                .unwrap()
                .context_window,
            32000
        );
        assert_eq!(
            addition(&provider, "b", Some(&offer))
                .unwrap()
                .context_window,
            0
        );
        provider.models.push(llm::ProviderModel {
            id: "alias".into(),
            upstream_model: "a".into(),
            ..Default::default()
        });
        assert!(addition(&provider, "a", None).is_none());
        assert!(addition(&provider, "a", Some(&offer)).is_none());
    }
}
