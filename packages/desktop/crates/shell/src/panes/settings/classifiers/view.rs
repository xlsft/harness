use super::*;
use gpui::{Div, Render, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, icon_button, menu_item, pane, row};

fn model_name(model: &ProviderModel) -> &str {
    if !model.display_name.is_empty() {
        &model.display_name
    } else if !model.upstream_model.is_empty() {
        &model.upstream_model
    } else {
        &model.id
    }
}

impl Catalog {
    fn provider_name(&self, id: &str) -> String {
        if id.is_empty() {
            return tt("settings.classifiers.rules").into();
        }
        self.classifiers()
            .find(|p| p.id == id)
            .map_or_else(|| id.to_owned(), |p| p.display_name.clone())
    }

    fn model_name(&self, id: &str) -> String {
        if id.is_empty() {
            return tt("settings.classifiers.background").into();
        }
        self.models()
            .find(|(_, m)| m.id == id)
            .map_or_else(|| id.to_owned(), |(_, m)| model_name(m).into())
    }

    fn providers(&self, server: bool) -> Vec<(Change, String)> {
        let mut options = Vec::new();
        if !server {
            options.push((
                Change::Personal(Choice::Unspecified, String::new()),
                format!(
                    "{} · {}",
                    tt("settings.classifiers.server"),
                    self.provider_name(&self.personal.default_provider_id)
                ),
            ));
        }
        let change = |id: String| {
            if server {
                Change::Server(id)
            } else {
                Change::Personal(
                    if id.is_empty() {
                        Choice::None
                    } else {
                        Choice::Provider
                    },
                    id,
                )
            }
        };
        options.push((
            change(String::new()),
            tt("settings.classifiers.rules").into(),
        ));
        options.extend(
            self.classifiers()
                .map(|p| (change(p.id.clone()), p.display_name.clone())),
        );
        options
    }

    fn fallbacks(&self, server: bool) -> Vec<(Change, String)> {
        let change = if server {
            Change::ServerModel
        } else {
            Change::PersonalModel
        };
        let default = if server {
            tt("settings.classifiers.background")
        } else {
            tt("settings.classifiers.server")
        };
        let mut options = vec![(change(String::new()), default.to_owned())];
        options.extend(self.models().map(|(provider, model)| {
            (
                change(model.id.clone()),
                format!("{} · {}", provider.display_name, model_name(model)),
            )
        }));
        options
    }
}

impl Classifiers {
    fn picker(
        &self,
        id: usize,
        label: String,
        selected: Change,
        options: Vec<(Change, String)>,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let display = options
            .iter()
            .find(|(choice, _)| *choice == selected)
            .map(|(_, name)| name.clone())
            .unwrap_or_else(|| match &selected {
                Change::Personal(_, id)
                | Change::PersonalModel(id)
                | Change::Server(id)
                | Change::ServerModel(id)
                | Change::DecisionModel(_, id) => id.clone(),
            });
        let items = options
            .into_iter()
            .map(|(choice, name)| {
                let checked = choice == selected;
                let review = format!("{label} · {name}");
                menu_item(name)
                    .selected(checked)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if !checked {
                            this.choose(choice.clone(), review.clone(), cx);
                        }
                    }))
            })
            .collect::<Vec<_>>();
        pane::field(
            label,
            pane::select_menu(("classifier", id), display, theme)
                .disabled(self.write.loading() || self.confirmation.is_some())
                .items(items),
            theme,
        )
    }

    fn choices(&self, data: &Catalog, theme: Theme, cx: &Context<Self>) -> Div {
        let personal = data.personal.mine.clone().unwrap_or_default();
        let current = Change::Personal(
            personal.choice(),
            if personal.choice() == Choice::Provider {
                personal.provider_id
            } else {
                String::new()
            },
        );
        let mut form = column()
            .flex_none()
            .gap(px(8.))
            .child(self.picker(
                0,
                tt("settings.classifiers.personal").into(),
                current,
                data.providers(false),
                theme,
                cx,
            ))
            .child(self.picker(
                1,
                tt("settings.classifiers.personalModel").into(),
                Change::PersonalModel(personal.llm_model),
                data.fallbacks(false),
                theme,
                cx,
            ))
            .child(div().text_color(theme.muted).child(format_tt(
                "settings.classifiers.personalHint",
                &[&data.model_name(&data.personal.default_llm_model)],
            )));
        if !data.providers.can_manage_global {
            return form;
        }
        if let Some(server) = &data.server {
            let selected = if server.enabled {
                server.provider_id.clone()
            } else {
                String::new()
            };
            form = form
                .child(pane::section(tt("settings.classifiers.server"), theme))
                .child(
                    div()
                        .text_color(theme.muted)
                        .child(tt("settings.classifiers.serverHint")),
                )
                .child(self.picker(
                    2,
                    tt("settings.classifiers.title").into(),
                    Change::Server(selected),
                    data.providers(true),
                    theme,
                    cx,
                ))
                .child(self.picker(
                    3,
                    tt("settings.classifiers.serverModel").into(),
                    Change::ServerModel(server.llm_model.clone()),
                    data.fallbacks(true),
                    theme,
                    cx,
                ));
        }
        for (index, provider) in data.classifiers().enumerate() {
            if !provider.editable
                || provider.r#type != "decision-model"
                || provider.models.len() < 2
            {
                continue;
            }
            let choice = |model: &ProviderModel| {
                Change::DecisionModel(provider.id.clone(), model.id.clone())
            };
            let options = provider
                .models
                .iter()
                .map(|model| (choice(model), model_name(model).to_owned()))
                .collect();
            form = form.child(self.picker(
                4 + index,
                format_tt(
                    "settings.classifiers.decisionModel",
                    &[&provider.display_name],
                ),
                choice(&provider.models[0]),
                options,
                theme,
                cx,
            ));
        }
        form
    }
}

impl Render for Classifiers {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let mut body = pane::body("classifiers", theme)
            .text_size(px(12.))
            .child(
                pane::section(tt("settings.classifiers.title"), theme)
                    .justify_between()
                    .child(
                        icon_button("refresh", "refresh", tt("common.action.refresh"), theme)
                            .disabled(self.write.loading())
                            .on_click(cx.listener(|this, _, _, cx| this.load(cx))),
                    ),
            )
            .child(
                div()
                    .text_color(theme.muted)
                    .child(tt("settings.classifiers.description")),
            );
        if let Some((_, label)) = &self.confirmation {
            return body
                .child(
                    div()
                        .text_color(theme.warn)
                        .child(tt("settings.classifiers.confirm")),
                )
                .child(div().child(label.clone()))
                .child(
                    row()
                        .gap(px(6.))
                        .child(
                            button("cancel", tt("common.action.cancel"), theme).on_click(
                                cx.listener(|this, _, _, cx| {
                                    this.confirmation = None;
                                    cx.notify();
                                }),
                            ),
                        )
                        .child(
                            button("confirm", tt("common.action.confirm"), theme)
                                .on_click(cx.listener(|this, _, _, cx| this.confirm(cx))),
                        ),
                );
        }
        if let Some(message) = self.catalog.error() {
            return body.child(pane::retry(
                message.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        if let Some(message) = self.write.error() {
            body = body.child(div().text_color(theme.bad).child(message.to_owned()));
        }
        match self.catalog.data() {
            Some(data) => body.child(self.choices(data, theme, cx)),
            None => body.child(pane::loading(theme)),
        }
    }
}
