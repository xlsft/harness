//! Auto mode first checks rules, optionally consults a classifier, then uses a fallback model.

#[cfg(test)]
mod tests;
mod view;

use super::{PaneContext, Resource};
use gpui::{AnyView, App, AppContext, Context, Window};
use harness_actions::Service;
use harness_wire::harness::llm::v1::{
    Classifier, ClassifierChoice as Choice, DecisionModels, GetMyClassifierResponse,
    ListProvidersResponse, Provider, ProviderModel, ProviderScope, SetClassifierRequest,
    SetMyClassifierRequest, UpdateProviderRequest,
};

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let mut settings = Classifiers {
            service: ctx.service,
            catalog: Resource::default(),
            write: Resource::default(),
            confirmation: None,
        };
        settings.load(cx);
        settings
    })
    .into()
}

struct Classifiers {
    service: Service,
    catalog: Resource<Catalog>,
    write: Resource<()>,
    confirmation: Option<(Change, String)>,
}

struct Catalog {
    providers: ListProvidersResponse,
    personal: GetMyClassifierResponse,
    server: Option<Classifier>,
}

#[derive(Clone, PartialEq)]
enum Change {
    Personal(Choice, String),
    PersonalModel(String),
    Server(String),
    ServerModel(String),
    DecisionModel(String, String),
}

impl Catalog {
    async fn read(service: Service) -> Result<Self, String> {
        let providers = service.list_providers(Default::default()).await?;
        let personal = service.get_my_classifier(Default::default()).await?;
        let server = if providers.can_manage_global {
            Some(
                service
                    .get_classifier(Default::default())
                    .await?
                    .classifier
                    .unwrap_or_else(Self::initial_server),
            )
        } else {
            None
        };
        Ok(Self {
            providers,
            personal,
            server,
        })
    }

    // An absent server document uses the same initial decision thresholds as the dashboard.
    fn initial_server() -> Classifier {
        Classifier {
            min_probability: 0.8,
            min_margin: 0.15,
            on_uncertain: "next".into(),
            timeout_ms: 3000,
            ..Default::default()
        }
    }

    fn classifiers(&self) -> impl Iterator<Item = &Provider> {
        self.providers.providers.iter().filter(|p| {
            p.scope() == ProviderScope::Global
                && p.group == "classifier"
                && p.enabled
                && !p.id.is_empty()
        })
    }

    fn models(&self) -> impl Iterator<Item = (&Provider, &ProviderModel)> {
        self.providers
            .providers
            .iter()
            .filter(|p| p.scope() == ProviderScope::Global && p.group == "llm")
            .flat_map(|p| {
                p.models
                    .iter()
                    .filter(|m| !m.id.is_empty())
                    .map(move |m| (p, m))
            })
    }

    fn provider_allowed(&self, id: &str) -> bool {
        self.classifiers().any(|provider| provider.id == id)
    }

    fn model_allowed(&self, id: &str) -> bool {
        id.is_empty() || self.models().any(|(_, model)| model.id == id)
    }

    fn personal_request(&self, change: &Change) -> Option<SetMyClassifierRequest> {
        let mut mine = self.personal.mine.clone().unwrap_or_default();
        match change {
            Change::Personal(choice, id) => {
                if *choice == Choice::Provider && !self.provider_allowed(id) {
                    return None;
                }
                mine.set_choice(*choice);
                mine.provider_id.clone_from(id);
            }
            Change::PersonalModel(id) if self.model_allowed(id) => mine.llm_model.clone_from(id),
            _ => return None,
        }
        if mine.choice() != Choice::Provider {
            mine.provider_id.clear();
        }
        Some(SetMyClassifierRequest { mine: Some(mine) })
    }

    fn server_request(&self, change: &Change) -> Option<SetClassifierRequest> {
        if !self.providers.can_manage_global {
            return None;
        }
        let mut classifier = self.server.clone()?;
        match change {
            Change::Server(id) if id.is_empty() || self.provider_allowed(id) => {
                // Endpoint and decision model belong to the previous provider.
                classifier.enabled = !id.is_empty();
                classifier.provider_id.clone_from(id);
                classifier.model.clear();
                classifier.endpoint.clear();
            }
            Change::ServerModel(id) if self.model_allowed(id) => {
                classifier.llm_model.clone_from(id)
            }
            _ => return None,
        }
        Some(SetClassifierRequest {
            classifier: Some(classifier),
        })
    }

    fn decision_request(&self, provider: &str, selected: &str) -> Option<UpdateProviderRequest> {
        if !self.providers.can_manage_global {
            return None;
        }
        let provider = self
            .classifiers()
            .find(|p| p.editable && p.id == provider && p.r#type == "decision-model")?;
        let mut ids = provider
            .models
            .iter()
            .map(|m| m.upstream_model.clone())
            .collect::<Vec<_>>();
        let index = provider.models.iter().position(|m| m.id == selected)?;
        if index == 0 || ids.iter().any(String::is_empty) {
            return None;
        }
        ids[..=index].rotate_right(1);
        Some(UpdateProviderRequest {
            id: provider.id.clone(),
            decision_models: Some(DecisionModels { ids }),
            ..Default::default()
        })
    }
}

impl Classifiers {
    fn load(&mut self, cx: &mut Context<Self>) {
        if self.write.loading() {
            return;
        }
        self.confirmation = None;
        self.write.clear();
        self.catalog.load(
            cx,
            |this| &mut this.catalog,
            Catalog::read(self.service.clone()),
        );
    }

    fn choose(&mut self, change: Change, label: String, cx: &mut Context<Self>) {
        if self.write.loading() || self.confirmation.is_some() {
            return;
        }
        let Some(catalog) = self.catalog.data() else {
            return;
        };
        match change {
            Change::Personal(..) | Change::PersonalModel(_) => {
                if let Some(request) = catalog.personal_request(&change) {
                    let service = self.service.clone();
                    self.save(
                        async move { service.set_my_classifier(request).await.map(drop) },
                        cx,
                    );
                }
            }
            _ if catalog.providers.can_manage_global => {
                self.confirmation = Some((change, label));
                cx.notify();
            }
            _ => {}
        }
    }

    fn confirm(&mut self, cx: &mut Context<Self>) {
        if self.write.loading() {
            return;
        }
        let Some((change, _)) = self.confirmation.take() else {
            return;
        };
        let Some(catalog) = self.catalog.data() else {
            return;
        };
        let service = self.service.clone();
        if let Change::DecisionModel(provider, model) = change {
            if let Some(request) = catalog.decision_request(&provider, &model) {
                self.save(
                    async move { service.update_provider(request).await.map(drop) },
                    cx,
                );
            }
        } else if let Some(request) = catalog.server_request(&change) {
            self.save(
                async move { service.set_classifier(request).await.map(drop) },
                cx,
            );
        }
        cx.notify();
    }

    fn save(
        &mut self,
        operation: impl Future<Output = Result<(), String>> + 'static,
        cx: &mut Context<Self>,
    ) {
        self.write
            .load_then(cx, |this| &mut this.write, operation, Self::load);
    }
}
