//! Device plans use different agent RPCs but share status, login and removal controls.
use super::*;
use agent::{GetChatGptSubscriptionResponse, SubscriptionProvider};
use harness_actions::Stream;

const CHATGPT: &str = "chatgpt";
const COPILOT: &str = "github-copilot-cli";

enum Plan<'a> {
    Chat(&'a GetChatGptSubscriptionResponse),
    Other(&'a SubscriptionProvider),
}

impl Plan<'_> {
    fn id(&self) -> &str {
        match self {
            Self::Chat(_) => CHATGPT,
            Self::Other(plan) => &plan.id,
        }
    }
    fn name(&self) -> &str {
        match self {
            Self::Chat(_) => "ChatGPT",
            Self::Other(plan) => &plan.name,
        }
    }
    fn usage(&self) -> Option<&'static str> {
        match self.id() {
            CHATGPT => Some("https://chatgpt.com/settings/usage"),
            "kimi-code" => Some("https://www.kimi.com/code/console"),
            "kimi-code-global" => Some("https://www.kimi.ai/code/console"),
            "zai-coding" => Some("https://z.ai/manage-apikey/coding-plan/personal/usage"),
            "huggingface" => Some("https://huggingface.co/settings/billing"),
            "minimax-plan" => Some("https://platform.minimax.io/user-center/payment/token-plan"),
            "ollama-cloud" => Some("https://ollama.com/settings"),
            _ => None,
        }
    }

    fn connected(&self) -> bool {
        match self {
            Self::Chat(plan) => plan.connected,
            Self::Other(plan) => plan.connected,
        }
    }
    fn disabled(&self) -> bool {
        match self {
            Self::Chat(plan) => plan.disabled,
            Self::Other(plan) => plan.disabled,
        }
    }
    fn oauth(&self) -> bool {
        match self {
            Self::Chat(_) => true,
            Self::Other(plan) => plan.oauth,
        }
    }
}

#[derive(Default)]
pub(super) struct Subscriptions {
    chat: Resource<GetChatGptSubscriptionResponse>,
    pub(super) authorization: Option<String>,
    unconfirmed: bool,
}

fn accepts(id: &str, address: &str) -> bool {
    let endpoint = match id {
        CHATGPT => "https://auth.openai.com/api/accounts/authorize",
        "huggingface" => "https://huggingface.co/oauth/authorize",
        _ => return false,
    };
    harness_links::browser_address(address) && address.split(['?', '#']).next() == Some(endpoint)
}

async fn authorize<T>(
    mut stream: Stream<T>,
    event: impl Fn(T) -> (bool, String),
    mut launch: impl FnMut(String) -> Result<(), String>,
) -> Result<(), String> {
    let mut launched = false;
    while let Some(frame) = stream.next().await? {
        let (connected, address) = event(frame);
        if connected {
            return Ok(());
        }
        if launched {
            break;
        }
        launch(address)?;
        launched = true;
    }
    Err(tt("auth.error.signIn").into())
}

impl Providers {
    pub(super) fn load_chat(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.plans
            .chat
            .load(cx, |this| &mut this.plans.chat, async move {
                service
                    .get_chat_gpt_subscription(agent::GetChatGptSubscriptionRequest {})
                    .await
            });
    }

    fn plan(&self) -> Option<Plan<'_>> {
        let Catalog::Plans(data) = self.catalog.data()? else {
            return None;
        };
        let id = self.selected.as_deref()?;
        if id == CHATGPT {
            return self.plans.chat.data().map(Plan::Chat);
        }
        data.providers
            .iter()
            .find(|plan| plan.id == id)
            .map(Plan::Other)
    }

    pub(super) fn connect(&mut self, key: Option<String>, cx: &mut Context<Self>) {
        let Some(plan) = self
            .plan()
            .filter(|plan| !plan.disabled() && !plan.connected())
        else {
            return;
        };
        let id = plan.id().to_owned();
        if self.busy() || (!plan.oauth() && key.is_none()) || (id == CHATGPT && key.is_some()) {
            return;
        }
        self.plans.authorization = None;
        self.plans.unconfirmed = false;
        let browser = key.is_none();
        let service = self.ctx.service.clone();
        let owner = cx.weak_entity();
        let mut app = cx.to_async();
        self.mutate(
            async move {
                let launch = |address: String| {
                    let error = tt("auth.error.signIn");
                    if !browser || !accepts(&id, &address) {
                        return Err(error.to_owned());
                    }
                    owner
                        .update(&mut app, |this, cx| {
                            cx.open_url(&address);
                            this.plans.authorization = Some(address);
                            cx.notify();
                        })
                        .map_err(|_| error.to_owned())
                };
                if id == CHATGPT {
                    let events = service
                        .connect_chat_gpt(agent::ConnectChatGptRequest {})
                        .await?;
                    authorize(
                        events,
                        |frame| (frame.connected, frame.authorization_url),
                        launch,
                    )
                    .await
                } else {
                    let events = service
                        .connect_subscription(agent::ConnectSubscriptionRequest {
                            provider_id: id.clone(),
                            api_key: key,
                        })
                        .await?;
                    authorize(
                        events,
                        |frame| (frame.connected, frame.authorization_url),
                        launch,
                    )
                    .await
                }
            },
            cx,
        );
    }

    pub(super) fn disconnect(&mut self, cx: &mut Context<Self>) {
        let Some(plan) = self.plan().filter(Plan::connected) else {
            return;
        };
        let id = plan.id().to_owned();
        let service = self.ctx.service.clone();
        let owner = cx.weak_entity();
        let mut app = cx.to_async();
        self.mutate(
            async move {
                if id == CHATGPT {
                    let result = service
                        .disconnect_chat_gpt(agent::DisconnectChatGptRequest {})
                        .await?;
                    let _ = owner.update(&mut app, |this, _| {
                        this.plans.unconfirmed = result.revocation_unconfirmed
                    });
                } else {
                    service
                        .disconnect_subscription(agent::DisconnectSubscriptionRequest {
                            provider_id: id,
                        })
                        .await?;
                }
                Ok(())
            },
            cx,
        );
    }

    pub(super) fn subscriptions(
        &self,
        mut body: Stateful<Div>,
        data: &agent::ListSubscriptionsResponse,
        query: &str,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        if self.plans.unconfirmed {
            body = body.child(
                div()
                    .text_color(theme.warn)
                    .child(tt("providers.subscription.revocation")),
            );
        }
        if let Some(error) = self.plans.chat.error() {
            body = body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load_chat(cx)),
            ));
        }
        if let Some(plan) = self.plan() {
            return self.plan_details(body, plan, theme, cx);
        }
        if self.plans.chat.loading() {
            body = body.child(pane::loading(theme));
        }
        let mut empty = true;
        let plans = self.plans.chat.data().map(Plan::Chat).into_iter().chain(
            data.providers
                .iter()
                .filter(|p| p.id != CHATGPT)
                .map(Plan::Other),
        );
        for plan in plans.filter(|p| p.name().to_lowercase().contains(query)) {
            let status = if plan.connected() {
                tt("common.status.connected")
            } else if plan.disabled() {
                tt("common.status.disabled")
            } else {
                ""
            };
            body = body.child(self.entry(plan.id(), plan.name(), "box", status, theme, cx));
            empty = false;
        }
        if "github copilot".contains(query) {
            body = body.child(
                Self::choice(
                    "copilot",
                    "GitHub Copilot",
                    icon("agent", 16., theme.strong),
                    tt("providers.subscription.copilot"),
                    "",
                    theme,
                )
                .on_click(cx.listener(|this, _, window, cx| {
                    this.switch(Tab::Acp, window, cx);
                    this.select(Some(COPILOT.into()), cx);
                })),
            );
            empty = false;
        }
        body.when(empty && !self.plans.chat.loading(), |body| {
            body.child(pane::empty(
                "search",
                tt("providers.search.noMatches"),
                "",
                theme,
            ))
        })
    }

    fn plan_details(
        &self,
        mut body: Stateful<Div>,
        plan: Plan<'_>,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let name = plan.name().to_owned();
        body = body.child(Self::header(
            "box",
            &name,
            if plan.connected() {
                tt("providers.subscription.device")
            } else {
                tt("extensions.scope.device")
            },
            theme,
        ));
        if plan.connected() {
            let prefix = format!("local:{}/", plan.id());
            body = body.child(pane::section(tt("models.catalog.title"), theme));
            let mut empty = true;
            if let Some(profile) = self.ctx.profile(cx) {
                for model in profile
                    .models
                    .iter()
                    .filter(|model| model.id.starts_with(&prefix))
                {
                    let name = [model.display_name.as_str(), model.display_id.as_str()]
                        .into_iter()
                        .find(|value| !value.is_empty())
                        .unwrap_or_else(|| model.id.trim_start_matches(&prefix));
                    body = body.child(self.model(
                        name,
                        context_size(model.context_window).unwrap_or_default(),
                        theme,
                    ));
                    empty = false;
                }
            }
            if empty {
                body = body.child(format_tt("providers.models.count", &[&0]));
            }
            let mut controls =
                row()
                    .justify_between()
                    .child(self.remove(name, Change::Disconnect, theme, cx));
            if let Some(url) = plan.usage() {
                controls = controls.child(
                    button("usage", tt("providers.subscription.usage"), theme)
                        .on_click(move |_, _, cx| cx.open_url(url)),
                );
            }
            return body.child(controls);
        }
        if plan.disabled() {
            return body.child(tt("providers.subscription.disabled"));
        }
        if plan.id() == "huggingface" {
            body = body.child(
                div()
                    .text_color(theme.warn)
                    .child(tt("providers.subscription.credits")),
            );
        }
        if self.save.loading() {
            if let Some(url) = self.plans.authorization.clone() {
                body = body.child(tt("auth.device.waiting")).child(
                    button("reopen", tt("auth.device.signIn"), theme)
                        .on_click(move |_, _, cx| cx.open_url(&url)),
                );
            }
            return body.child(self.cancel_transfer(theme, cx));
        }
        if plan.oauth() {
            body = body.child(
                button("connect", tt("auth.device.signIn"), theme)
                    .primary()
                    .disabled(self.busy())
                    .on_click(cx.listener(|this, _, _, cx| this.connect(None, cx))),
            );
        }
        if let Plan::Other(provider) = plan {
            body = body.children(Self::get_key(&provider.key_url, theme));
            body =
                body.child(
                    button(
                        "token",
                        if provider.oauth {
                            tt("providers.subscription.token")
                        } else {
                            tt("providers.form.apiKey")
                        },
                        theme,
                    )
                    .disabled(self.busy())
                    .on_click(cx.listener(|this, _, window, cx| {
                        this.secret(Target::Subscription, window, cx)
                    })),
                );
        }
        body
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn usage_links_come_from_the_catalog_mapping_only() {
        let mut plan = SubscriptionProvider {
            id: "huggingface".into(),
            key_url: "https://example.org".into(),
            ..Default::default()
        };
        assert_eq!(
            Plan::Other(&plan).usage(),
            Some("https://huggingface.co/settings/billing")
        );
        plan.id = "unknown".into();
        assert!(Plan::Other(&plan).usage().is_none());
    }

    #[test]
    fn authorization_requires_the_selected_provider_and_its_exact_endpoint() {
        let chat = "https://auth.openai.com/api/accounts/authorize?state=a";
        let hub = "https://huggingface.co/oauth/authorize?state=b";
        assert!(accepts(CHATGPT, chat));
        assert!(accepts("huggingface", hub));
        assert!(!accepts("huggingface", chat));
        assert!(!accepts("other", hub));
        for url in [
            "https://auth.openai.com.fake/api/accounts/authorize",
            "http://auth.openai.com/api/accounts/authorize",
            "https://auth.openai.com/api/accounts/authorize/more",
            "https://user@auth.openai.com/api/accounts/authorize",
        ] {
            assert!(!accepts(CHATGPT, url));
        }
    }
}
