//! Provider settings use the same connected service as the model picker.

mod form;
mod local;
mod remote;

use super::{PaneContext, resource::Resource};
use form::{Change, Form};
use gpui::{
    AnyView, App, Context, Div, Entity, Render, Stateful, Subscription, Window, div, prelude::*, px,
};
use harness_input::{Changed, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{
    Theme, button, column, icon, icon_button, list_action, pane, row, spinner, tooltip,
};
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
            Self::Api => tt("API providers"),
            Self::Subscriptions => tt("Subscriptions"),
            Self::Local => tt("Local providers"),
            Self::Acp => tt("ACP providers"),
        }
    }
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
    form: Option<Form>,
}

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Providers>| {
        let tab = match ctx.section.as_deref() {
            Some("local") => Tab::Local,
            Some("subscriptions") => Tab::Subscriptions,
            Some("acp") => Tab::Acp,
            _ => Tab::Api,
        };
        let query = cx.new(|cx| TextInput::single_line(tt("Search providers"), window, cx));
        let mut this = Providers {
            ctx,
            tab,
            _watch: cx.subscribe(&query, |_, _, _: &Changed, cx| cx.notify()),
            query,
            catalog: Resource::default(),
            save: Resource::default(),
            models: Resource::default(),
            selected: None,
            form: None,
        };
        this.load(false, cx);
        this
    })
    .into()
}

impl Providers {
    fn load(&mut self, refresh: bool, cx: &mut Context<Self>) {
        if self.save.loading() {
            return;
        }
        let service = self.ctx.service.clone();
        let tab = self.tab;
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
                if refresh && matches!(tab, Tab::Local | Tab::Api) {
                    this.refresh_models(cx);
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
        self.save.loading() || self.catalog.loading()
    }

    fn select(&mut self, id: Option<String>, cx: &mut Context<Self>) {
        if self.save.loading() {
            return;
        }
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
                        change: Change::Provider | Change::Endpoint,
                        ..
                    })
                ) {
                    this.selected = None;
                }
                this.form = None;
                this.catalog.clear();
                this.load(true, cx);
            },
        );
    }

    fn identity(name: &str, description: String, theme: Theme) -> Div {
        column()
            .flex_1()
            .min_w_0()
            .gap(px(2.))
            .child(
                div()
                    .truncate()
                    .text_color(theme.strong)
                    .child(name.to_owned()),
            )
            .child(
                div()
                    .truncate()
                    .text_size(px(11.5))
                    .text_color(theme.muted)
                    .child(description),
            )
    }

    fn header(glyph: &'static str, name: &str, address: &str, theme: Theme) -> Div {
        row()
            .gap(px(8.))
            .child(icon(glyph, 16., theme.muted))
            .child(Self::identity(name, address.into(), theme))
    }

    fn remove(
        &self,
        target: String,
        change: Change,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> harness_ui::Button {
        button("remove-provider", tt("Remove"), theme)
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
            .child(Self::identity(name, description, theme))
    }

    fn toolbar(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let detail = self.selected.is_some() || self.form.is_some();
        let mut bar = pane::toolbar(theme);
        if detail {
            bar = bar
                .child(
                    icon_button("back", "arrow-left", tt("Back"), theme)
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
            icon_button("refresh", "refresh", tt("Refresh"), theme)
                .disabled(disabled)
                .on_click(cx.listener(|this, _, _, cx| this.load(true, cx))),
        )
    }

    fn entry(
        &self,
        id: &str,
        name: &str,
        glyph: &'static str,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let key = id.to_owned();
        list_action(
            pane::item(gpui::SharedString::from(key.clone()), theme),
            theme,
        )
        .h(px(38.))
        .tooltip(tooltip(name.to_owned()))
        .child(icon(glyph, 15., theme.muted))
        .child(div().min_w_0().flex_1().truncate().child(name.to_owned()))
        .child(icon("right", 12., theme.muted))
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
        let mut body = pane::body("providers-body", theme);
        let mut empty = true;
        match catalog {
            Catalog::Local(data) => {
                if data.disabled_by_policy {
                    return body.child(pane::empty(
                        "server",
                        tt("Your administrator turned off local models."),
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
                            theme,
                            cx,
                        ));
                    }
                }
            }
            Catalog::Api(data) => {
                for provider in data.providers.iter().filter(|p| p.group == "llm") {
                    if self.selected.as_deref() == Some(&provider.id) {
                        return self.remote(body, provider, theme, cx);
                    }
                    if matches(&provider.display_name) {
                        empty = false;
                        body = body.child(self.entry(
                            &provider.id,
                            &provider.display_name,
                            "box",
                            theme,
                            cx,
                        ));
                    }
                }
            }
            Catalog::Plans(data) => {
                for plan in data.providers.iter().filter(|p| matches(&p.name)) {
                    empty = false;
                    body = body.child(
                        pane::section(plan.name.clone(), theme)
                            .child(if plan.disabled {
                                tt("Disabled")
                            } else if plan.connected {
                                tt("Connected")
                            } else {
                                tt("Not connected")
                            })
                            .when(plan.connected, |row| {
                                row.child(format_tt("{0} models", &[&plan.model_count]))
                            }),
                    );
                }
            }
            Catalog::Acp(data) => {
                if !data.registry_error.is_empty() {
                    body = body.child(pane::error(
                        tt("Could not refresh the agent registry."),
                        theme,
                    ));
                }
                for agent in data.agents.iter().filter(|a| matches(&a.name)) {
                    empty = false;
                    body = body
                        .child(
                            pane::section(agent.name.clone(), theme)
                                .child(agent.latest_version.clone()),
                        )
                        .child(
                            div()
                                .text_color(theme.muted)
                                .child(agent.description.clone()),
                        );
                }
            }
        }
        body.when(empty, |body| {
            body.child(pane::empty(
                "search",
                tt("No available providers match."),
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
        if self.selected.is_none() && self.form.is_none() {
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
        view.child(self.render_catalog(catalog, theme, cx)).when(
            self.selected.is_none()
                && matches!(catalog,Catalog::Local(data) if !data.disabled_by_policy),
            |view| {
                view.child(
                    button("custom-endpoint", tt("Custom endpoint"), theme)
                        .disabled(self.busy())
                        .on_click(cx.listener(|this, _, window, cx| this.add_local(window, cx))),
                )
            },
        )
    }
}
