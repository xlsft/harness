//! Connection-scoped WebSearch defaults and provider checks.
use gpui::{AnyView, App, Context, Render, Window, div, prelude::*};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, menu_item, pane};
use harness_wire::harness::llm::v1::{
    GetSearchRequest, ListPresetsRequest, ListProvidersRequest, ListProvidersResponse, Provider,
    ProviderPreset, ProviderScope, SearchSettings, SetMySearchRequest, SetSearchDefaultRequest,
    TestProviderRequest, TestProviderResponse,
};

use super::{Pane, PaneContext, Resource};

const BUILTIN: &str = "searxng";

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let mut pane = Search {
            ctx,
            providers: Resource::default(),
            builtin: Resource::default(),
            settings: Resource::default(),
            test: Resource::default(),
            testing: String::new(),
        };
        pane.load(cx);
        pane
    })
    .into()
}

struct Search {
    ctx: PaneContext,
    providers: Resource<ListProvidersResponse>,
    builtin: Resource<Option<ProviderPreset>>,
    settings: Resource<SearchSettings>,
    test: Resource<TestProviderResponse>,
    testing: String,
}

fn eligible(provider: &Provider, global: bool) -> bool {
    provider.group == "search"
        && provider.enabled
        && !provider.id.is_empty()
        && (!global || provider.scope() == ProviderScope::Global)
}

impl Search {
    fn load(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.providers
            .refresh(cx, |this| &mut this.providers, async move {
                service.list_providers(ListProvidersRequest {}).await
            });
        let service = self.ctx.service.clone();
        self.builtin
            .refresh(cx, |this| &mut this.builtin, async move {
                Ok(service
                    .list_presets(ListPresetsRequest {})
                    .await?
                    .presets
                    .into_iter()
                    .find(|preset| preset.group == "search" && preset.builtin))
            });
        let service = self.ctx.service.clone();
        self.settings
            .refresh(cx, |this| &mut this.settings, async move {
                service
                    .get_search(GetSearchRequest {})
                    .await?
                    .settings
                    .ok_or_else(|| tt("settings.search.unavailable").to_owned())
            });
    }

    fn select(&mut self, id: &str, global: bool, cx: &mut Context<Self>) {
        if self.settings.loading() || global && !self.settings.data().is_some_and(|s| s.editable) {
            return;
        }
        if id != BUILTIN
            && !id.is_empty()
            && !self.providers.data().is_some_and(|list| {
                list.providers
                    .iter()
                    .any(|provider| provider.id == id && eligible(provider, global))
            })
        {
            return;
        }
        let service = self.ctx.service.clone();
        let provider_id = id.to_owned();
        self.settings
            .refresh(cx, |this| &mut this.settings, async move {
                let settings = if global {
                    service
                        .set_search_default(SetSearchDefaultRequest { provider_id })
                        .await?
                        .settings
                } else {
                    service
                        .set_my_search(SetMySearchRequest { provider_id })
                        .await?
                        .settings
                };
                settings.ok_or_else(|| tt("settings.search.unavailable").to_owned())
            });
    }

    fn check(&mut self, provider_id: String, cx: &mut Context<Self>) {
        if self.test.loading() {
            return;
        }
        self.testing = provider_id.clone();
        let service = self.ctx.service.clone();
        self.test.load(cx, |this| &mut this.test, async move {
            service
                .test_provider(TestProviderRequest { provider_id })
                .await
        });
    }

    fn label(&self, id: &str) -> String {
        if id == BUILTIN {
            return self
                .builtin
                .data()
                .and_then(Option::as_ref)
                .map(|p| p.display_name.clone())
                .filter(|name| !name.is_empty())
                .unwrap_or_else(|| "SearXNG".into());
        }
        self.providers
            .data()
            .and_then(|list| list.providers.iter().find(|p| p.id == id))
            .map(|p| p.display_name.clone())
            .filter(|name| !name.is_empty())
            .unwrap_or_else(|| id.to_owned())
    }

    fn picker(
        &self,
        settings: &SearchSettings,
        global: bool,
        theme: Theme,
        cx: &Context<Self>,
    ) -> gpui::Div {
        let (label, id) = if global {
            (
                tt("settings.search.server"),
                if settings.default_provider_id.is_empty() {
                    BUILTIN
                } else {
                    &settings.default_provider_id
                },
            )
        } else {
            (
                tt("settings.search.personal"),
                settings.my_provider_id.as_str(),
            )
        };
        let name = |id: &str| {
            if id.is_empty() {
                tt("settings.search.inherit").to_owned()
            } else {
                self.label(id)
            }
        };
        let options = (!global).then_some("").into_iter().chain([BUILTIN]).chain(
            self.providers
                .data()
                .into_iter()
                .flat_map(|list| list.providers.iter())
                .filter(|provider| eligible(provider, global) && provider.id != BUILTIN)
                .map(|provider| provider.id.as_str()),
        );
        let menu = pane::select_menu(if global { "global" } else { "personal" }, name(id), theme)
            .disabled(self.settings.loading())
            .items(options.map(|option| {
                let action = menu_item(name(option)).selected(option == id);
                let action = if global {
                    action.confirm(tt("settings.search.confirmGlobal"))
                } else {
                    action
                };
                let option = option.to_owned();
                action.on_click(cx.listener(move |this, _, _, cx| this.select(&option, global, cx)))
            }));
        pane::setting(label, menu, theme)
    }
}

impl Render for Search {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let mut body = pane::body("search-settings", theme)
            .child(pane::section(tt("settings.search.title"), theme));
        if let Some(error) = self
            .settings
            .error()
            .or(self.providers.error())
            .or(self.builtin.error())
        {
            body = body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        let Some(settings) = self.settings.data() else {
            return body.when(self.settings.loading(), |body| {
                body.child(pane::loading(theme))
            });
        };
        let active = self.label(&settings.effective_provider_id);
        body = body
            .child(
                div()
                    .text_color(theme.muted)
                    .child(format_tt("settings.search.active", &[&active])),
            )
            .child(self.picker(settings, false, theme, cx))
            .when(settings.editable, |body| {
                body.child(self.picker(settings, true, theme, cx))
            });
        let providers = std::iter::once(BUILTIN).chain(
            self.providers
                .data()
                .into_iter()
                .flat_map(|list| list.providers.iter())
                .filter(|p| eligible(p, false) && p.id != BUILTIN)
                .map(|p| p.id.as_str()),
        );
        for (index, id) in providers.enumerate() {
            let provider = id.to_owned();
            body = body.child(pane::setting(
                self.label(id),
                button(("test", index), tt("settings.search.test"), theme)
                    .disabled(self.test.loading())
                    .on_click(cx.listener(move |this, _, _, cx| this.check(provider.clone(), cx))),
                theme,
            ));
            if self.testing == id {
                if let Some(error) = self.test.error() {
                    body = body.child(div().text_color(theme.bad).child(error.to_owned()));
                }
                if let Some(result) = self.test.data() {
                    body = body.child(
                        div()
                            .text_color(if result.ok { theme.ok } else { theme.bad })
                            .child(result.message.clone()),
                    );
                }
            }
        }
        body.child(
            button("manage", tt("workspace.pane.providers"), theme).on_click(cx.listener(
                |this, _, window, cx| this.ctx.open_target(Pane::Providers, "search", window, cx),
            )),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn global_defaults_exclude_private_disabled_and_non_search_providers() {
        let mut p = Provider {
            id: "personal".into(),
            group: "search".into(),
            scope: ProviderScope::Personal.into(),
            enabled: true,
            ..Default::default()
        };
        assert!(eligible(&p, false));
        assert!(!eligible(&p, true));
        p.scope = ProviderScope::Global.into();
        assert!(eligible(&p, true));
        p.enabled = false;
        assert!(!eligible(&p, false));
        p.enabled = true;
        p.group = "image".into();
        assert!(!eligible(&p, false));
    }
}
