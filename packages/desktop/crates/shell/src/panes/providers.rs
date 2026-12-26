//! Provider settings use the same connected service as the model picker.

mod acp;
mod credentials;
mod discovery;
mod form;
mod local;
mod preset;
mod pull;
mod remote;
mod subscriptions;

use super::{PaneContext, resource::Resource};
use credentials::Target;
use form::{Change, Form};
use gpui::{
    AnyView, App, Context, Div, Entity, Render, Stateful, Subscription, Window, div, prelude::*, px,
};
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, icon, icon_button, list_action, pane, row, spinner, tooltip};
use harness_wire::harness::{agent::v1 as agent, llm::v1 as llm};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Tab {
    Api,
    Subscriptions,
    Local,
    Acp,
}

impl Tab {
    fn title(self) -> &'static str {
        match self {
            Self::Api => tt("providers.category.api"),
            Self::Subscriptions => tt("providers.category.subscriptions"),
            Self::Local => tt("providers.category.local"),
            Self::Acp => tt("providers.category.acp"),
        }
    }
}

fn context_size(window: i64) -> Option<String> {
    (window >= 1000).then(|| {
        format_tt(
            "providers.model.contextThousands",
            &[&((window as f64 / 1e3).round())],
        )
    })
}

enum Catalog {
    Api(llm::ListProvidersResponse),
    Local(agent::ListLocalProvidersResponse),
    Plans(agent::ListSubscriptionsResponse),
    Acp(agent::ListAcpAgentsResponse),
}

struct Providers {
    ctx: PaneContext,
    tab: Tab,
    query: Entity<TextInput>,
    _watch: Subscription,
    selected: Option<String>,
    catalog: Resource<Catalog>,
    save: Resource<()>,
    models: Resource<agent::InitializeResponse>,
    presets: Resource<llm::ListPresetsResponse>,
    form: Option<Form>,
    plans: subscriptions::Subscriptions,
    discovery: discovery::Discovery,
    login: Resource<agent::AuthenticateAcpAgentResponse>,
    progress: Option<(String, u8)>,
}

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Providers>| {
        let tab = match ctx.section.as_deref() {
            Some("local") => Tab::Local,
            Some("subscriptions") => Tab::Subscriptions,
            Some("acp") => Tab::Acp,
            _ => Tab::Api,
        };
        let query = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("providers.search.placeholder")),
                window,
                cx,
            )
        });
        let mut this = Providers {
            ctx,
            tab,
            _watch: cx.subscribe(&query, |_, _, _: &Changed, cx| cx.notify()),
            query,
            catalog: Resource::default(),
            save: Resource::default(),
            models: Resource::default(),
            presets: Resource::default(),
            selected: None,
            form: None,
            plans: Default::default(),
            discovery: Default::default(),
            login: Default::default(),
            progress: None,
        };
        this.load(false, cx);
        this
    })
    .into()
}

impl Providers {
    fn group(&self) -> &'static str {
        match self.ctx.section.as_deref() {
            Some("search") => "search",
            Some("image") => "image",
            _ => "llm",
        }
    }

    fn load(&mut self, refresh: bool, cx: &mut Context<Self>) {
        if self.save.loading() {
            return;
        }
        let service = self.ctx.service.clone();
        let tab = self.tab;
        if tab == Tab::Api {
            self.load_protocols(cx);
        }
        if tab == Tab::Subscriptions {
            self.load_chat(cx);
        }
        let request = async move {
            match tab {
                Tab::Api => service
                    .list_providers(llm::ListProvidersRequest {})
                    .await
                    .map(Catalog::Api),
                Tab::Local => service
                    .list_local_providers(agent::ListLocalProvidersRequest { refresh })
                    .await
                    .map(Catalog::Local),
                Tab::Subscriptions => service
                    .list_subscriptions(agent::ListSubscriptionsRequest {})
                    .await
                    .map(Catalog::Plans),
                Tab::Acp => service
                    .list_acp_agents(agent::ListAcpAgentsRequest {
                        refresh,
                        cached_only: false,
                    })
                    .await
                    .map(Catalog::Acp),
            }
        };
        self.catalog.refresh_then(
            cx,
            |this| &mut this.catalog,
            request,
            move |this, cx| {
                if refresh && matches!(tab, Tab::Local | Tab::Api | Tab::Subscriptions) {
                    this.refresh_models(cx);
                } else if refresh && tab == Tab::Acp {
                    let _ = this
                        .ctx
                        .shell
                        .update(cx, |shell, cx| shell.refresh_agents(false, cx));
                }
            },
        );
    }

    fn refresh_models(&mut self, cx: &mut Context<Self>) {
        let ctx = self.ctx.clone();
        let initialize = async move {
            ctx.service
                .initialize(agent::InitializeRequest {
                    frontend: "desktop".into(),
                    frontend_version: env!("CARGO_PKG_VERSION").into(),
                })
                .await
        };
        self.models.load_then(
            cx,
            |this| &mut this.models,
            initialize,
            |this, cx| {
                if let Some(profile) = this.models.take() {
                    this.ctx.update_models(profile, cx);
                }
            },
        );
    }

    fn busy(&self) -> bool {
        self.save.loading() || self.catalog.loading() || self.login.loading()
    }

    fn select(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        if self.save.loading() {
            return;
        }
        self.plans.authorization = None;
        self.login.clear();
        self.progress = None;
        self.discovery = Default::default();
        self.selected = id;
        self.form = None;
        self.save.clear();
        cx.notify();
    }

    fn switch(&mut self, tab: Tab, window: &mut Window, cx: &mut Context<Self>) {
        if self.save.loading() || self.tab == tab {
            return;
        }
        self.select(None, cx);
        self.tab = tab;
        self.query
            .update(cx, |input, cx| input.set_value("", window, cx));
        self.catalog.clear();
        self.presets.clear();
        self.load(false, cx);
    }

    fn mutate<T: 'static>(
        &mut self,
        request: impl Future<Output = Result<T, String>> + 'static,
        cx: &mut Context<Self>,
    ) {
        if self.busy() {
            return;
        }
        self.save.load_then(
            cx,
            |this| &mut this.save,
            async move { request.await.map(drop) },
            |this, cx| {
                if matches!(
                    &this.form,
                    Some(Form::Confirm {
                        change: Change::Provider | Change::Endpoint | Change::Disconnect,
                        ..
                    })
                ) {
                    this.selected = None;
                }
                this.plans.authorization = None;
                this.form = None;
                this.discovery = Default::default();
                this.catalog.clear();
                this.load(true, cx);
            },
        );
    }

    fn get_key(url: &str, theme: Theme) -> Option<harness_ui::Button> {
        if !harness_links::browser_address(url) {
            return None;
        }
        let url = url.to_owned();
        Some(
            button("get-key", tt("providers.subscription.getKey"), theme)
                .on_click(move |_, _, cx| cx.open_url(&url)),
        )
    }

    fn header(glyph: &'static str, name: &str, address: &str, theme: Theme) -> Div {
        row()
            .gap(px(8.))
            .child(icon(glyph, 16., theme.muted))
            .child(pane::caption(name.to_owned(), address.to_owned(), theme))
    }

    fn remove(
        &self,
        target: String,
        change: Change,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> harness_ui::Button {
        let label = match change {
            Change::Uninstall => tt("providers.acp.uninstall"),
            Change::Disconnect => tt("providers.subscription.disconnect"),
            _ => tt("common.action.remove"),
        };
        button("remove-provider", label, theme)
            .color(theme.bad)
            .disabled(self.busy())
            .on_click(cx.listener(move |this, _, window, cx| {
                this.confirm(target.clone(), change.clone(), window, cx)
            }))
    }

    fn model(&self, name: &str, description: String, theme: Theme) -> Div {
        row()
            .flex_none()
            .gap(px(12.))
            .pl(px(40.))
            .py(px(8.))
            .border_t_1()
            .border_color(theme.line)
            .child(pane::caption(name.to_owned(), description, theme))
    }

    fn toolbar(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let detail = self.selected.is_some() || self.form.is_some();
        let mut bar = pane::toolbar(theme);
        if detail {
            bar = bar
                .child(
                    icon_button("back", "arrow-left", tt("common.action.back"), theme)
                        .disabled(self.save.loading())
                        .on_click(cx.listener(|this, _, _, cx| {
                            if this.form.take().is_none() {
                                this.select(None, cx);
                            }
                            this.save.clear();
                            cx.notify();
                        })),
                )
                .child(div().flex_1().truncate().child(self.tab.title()));
        } else {
            bar = bar.child(div().flex_1().min_w_0().child(self.query.clone()));
        }
        if self.busy() {
            return bar.child(spinner("provider-busy", 14., theme.muted));
        }
        if self.form.is_some() {
            return bar;
        }
        let disabled =
            matches!(self.catalog.data(), Some(Catalog::Local(data)) if data.disabled_by_policy);
        bar.child(
            icon_button("refresh", "refresh", tt("common.action.refresh"), theme)
                .disabled(disabled)
                .on_click(cx.listener(|this, _, _, cx| this.load(true, cx))),
        )
    }

    fn choice(
        id: &str,
        name: &str,
        leading: impl IntoElement,
        description: &str,
        status: &str,
        theme: Theme,
    ) -> Stateful<Div> {
        list_action(
            pane::item(gpui::SharedString::from(id.to_owned()), theme),
            theme,
        )
        .h(px(if description.is_empty() { 44. } else { 54. }))
        .px(px(8.))
        .gap(px(12.))
        .text_size(px(14.))
        .text_color(theme.strong)
        .tooltip(tooltip(name.to_owned()))
        .child(harness_ui::monogram(leading, theme))
        .child(pane::caption(
            name.to_owned(),
            description.to_owned(),
            theme,
        ))
        .when(!status.is_empty(), |view| {
            view.child(
                row()
                    .gap(px(6.))
                    .text_size(px(12.))
                    .text_color(theme.muted)
                    .child(div().size(px(8.)).rounded_full().bg(theme.accent))
                    .child(status.to_owned()),
            )
        })
        .child(icon("right", 14., theme.muted))
    }

    fn entry(
        &self,
        id: &str,
        name: &str,
        glyph: &'static str,
        status: &str,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let key = id.to_owned();
        Self::choice(id, name, icon(glyph, 16., theme.strong), "", status, theme)
            .on_click(cx.listener(move |this, _, _, cx| this.select(Some(key.clone()), cx)))
    }

    fn render_catalog(
        &self,
        catalog: &Catalog,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let query = self.query.read(cx).value().trim().to_lowercase();
        let matches = |text: &str| text.to_lowercase().contains(&query);
        let mut body = pane::body("providers-body", theme)
            .when(self.selected.is_none(), |body| body.gap(px(0.)));
        let mut empty = true;
        match catalog {
            Catalog::Local(data) => {
                if data.disabled_by_policy {
                    return body.child(pane::empty(
                        "server",
                        tt("providers.local.disabledByPolicy"),
                        "",
                        theme,
                    ));
                }
                for provider in data
                    .providers
                    .iter()
                    .filter(|p| p.kind() != agent::LocalProviderKind::Images)
                {
                    if self.selected.as_deref() == Some(&provider.id) {
                        return self.local(body, provider, theme, cx);
                    }
                    if matches(&provider.name) {
                        empty = false;
                        body = body.child(self.entry(
                            &provider.id,
                            &provider.name,
                            "server",
                            "",
                            theme,
                            cx,
                        ));
                    }
                }
            }
            Catalog::Api(data) => {
                for provider in data.providers.iter().filter(|p| p.group == self.group()) {
                    if self.selected.as_deref() == Some(&provider.id) {
                        return self.remote(body, provider, theme, cx);
                    }
                    if matches(&provider.display_name) {
                        empty = false;
                        body = body.child(self.entry(
                            &provider.id,
                            &provider.display_name,
                            "box",
                            "",
                            theme,
                            cx,
                        ));
                    }
                }
                return self.offers(body, data, &query, empty, theme, cx);
            }
            Catalog::Plans(data) => return self.subscriptions(body, data, &query, theme, cx),
            Catalog::Acp(data) => return self.acp(body, data, &query, theme, cx),
        }
        body.when(empty, |body| {
            body.child(pane::empty(
                "search",
                tt("providers.search.noMatches"),
                "",
                theme,
            ))
        })
    }
}

impl Render for Providers {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let mut view = pane::frame(theme);
        if self.group() == "llm" && self.selected.is_none() && self.form.is_none() {
            view = view.child(
                pane::toolbar(theme)
                    .id("provider-tabs")
                    .overflow_x_scroll()
                    .children(
                        [Tab::Api, Tab::Subscriptions, Tab::Local, Tab::Acp]
                            .into_iter()
                            .enumerate()
                            .map(|(n, tab)| {
                                pane::tab(("provider-tab", n), tab.title(), tab == self.tab, theme)
                                    .on_click(cx.listener(move |this, _, window, cx| {
                                        this.switch(tab, window, cx)
                                    }))
                            }),
                    ),
            );
        }
        view = view.child(self.toolbar(theme, cx));
        if let Some(error) = self.catalog.error() {
            view = view.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(true, cx)),
            ));
        }
        if let Some(error) = self.models.error() {
            view = view.child(pane::error(error.to_owned(), theme));
        }
        if let Some(error) = self.save.error() {
            view = view.child(pane::error(error.to_owned(), theme));
        }
        if let Some(form) = &self.form {
            return view.child(self.render_form(form, theme, cx));
        }
        let Some(catalog) = self.catalog.data() else {
            return view.when(self.catalog.loading(), |view| {
                view.child(pane::loading(theme))
            });
        };
        let view = view.child(self.render_catalog(catalog, theme, cx));
        let Some(label) = self.endpoint_label().filter(|_| self.selected.is_none()) else {
            return view;
        };
        view.child(
            button("custom-endpoint", label, theme)
                .disabled(self.busy())
                .on_click(cx.listener(|this, _, window, cx| this.add_endpoint(window, cx))),
        )
    }
}
