//! The selected preset declares its fields, credential modes and allowed choices.
use super::*;
use std::collections::HashMap;

pub(super) struct PresetForm {
    id: String,
    scope: llm::ProviderScope,
    fields: HashMap<String, Entity<TextInput>>,
    _watch: Vec<Subscription>,
}

fn offered(
    preset: &llm::ProviderPreset,
    data: &llm::ListProvidersResponse,
    scope: llm::ProviderScope,
) -> bool {
    if preset.builtin || preset.id.is_empty() {
        return false;
    }
    match scope {
        llm::ProviderScope::Global if !data.can_manage_global => return false,
        llm::ProviderScope::Personal if preset.group == "llm" && preset.local => return false,
        llm::ProviderScope::Global | llm::ProviderScope::Personal => {}
        _ => return false,
    }
    !data
        .providers
        .iter()
        .any(|p| p.preset_id == preset.id && p.scope() == scope)
}

fn applies(modes: &[String], mode: &str) -> bool {
    modes.is_empty() || modes.iter().any(|m| m == mode)
}

impl PresetForm {
    fn value<'a>(&'a self, name: &str, cx: &'a App) -> &'a str {
        self.fields
            .get(name)
            .map(|field| field.read(cx).value().trim())
            .unwrap_or_default()
    }

    fn accepts(&self, preset: &llm::ProviderPreset, cx: &App) -> bool {
        let mode = self.value("credential_mode", cx);
        if self.fields.values().any(|field| field.read(cx).composing()) {
            return false;
        }
        for spec in preset
            .fields
            .iter()
            .filter(|field| applies(&field.modes, mode))
        {
            let value = self.value(&spec.name, cx);
            if (spec.required && value.is_empty())
                || (spec.name == "base_url"
                    && !value.is_empty()
                    && !harness_links::browser_address(value))
            {
                return false;
            }
        }
        preset
            .options
            .iter()
            .filter(|option| !preset.cloud.is_empty() && applies(&option.modes, mode))
            .all(|spec| {
                let value = self.value(&spec.name, cx);
                if value.is_empty() {
                    return !spec.required;
                }
                match spec.kind.as_str() {
                    "number" => value
                        .parse::<i32>()
                        .is_ok_and(|v| (spec.min..=spec.max).contains(&v)),
                    "select" => spec.choices.iter().any(|choice| {
                        choice.value == value
                            && (!choice.global_only || self.scope == llm::ProviderScope::Global)
                    }),
                    _ => true,
                }
            })
    }

    pub(super) fn request(
        &self,
        owner: &Providers,
        cx: &App,
    ) -> Option<llm::CreateProviderRequest> {
        let (preset, data) = owner.offering(&self.id)?;
        if !offered(preset, data, self.scope) || !self.accepts(preset, cx) {
            return None;
        }
        let mode = self.value("credential_mode", cx);
        let mut request = llm::CreateProviderRequest {
            scope: self.scope as i32,
            preset_id: preset.id.clone(),
            ..Default::default()
        };
        for field in preset
            .fields
            .iter()
            .filter(|field| applies(&field.modes, mode))
        {
            let value = self.value(&field.name, cx);
            match field.name.as_str() {
                "api_key" => request.api_key = value.to_owned(),
                "base_url" => request.base_url = value.to_owned(),
                _ => return None,
            }
        }
        if !preset.cloud.is_empty() {
            for option in preset
                .options
                .iter()
                .filter(|option| applies(&option.modes, mode))
            {
                request
                    .options
                    .insert(option.name.clone(), self.value(&option.name, cx).to_owned());
            }
        }
        Some(request)
    }
}

impl Providers {
    fn offering(&self, id: &str) -> Option<(&llm::ProviderPreset, &llm::ListProvidersResponse)> {
        let Catalog::Api(data) = self.catalog.data()? else {
            return None;
        };
        let preset = self
            .presets
            .data()?
            .presets
            .iter()
            .find(|p| p.id == id && p.group == self.group())?;
        Some((preset, data))
    }

    pub(super) fn offers(
        &self,
        mut body: Stateful<Div>,
        data: &llm::ListProvidersResponse,
        query: &str,
        empty: bool,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        if let Some(error) = self.presets.error() {
            return body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load_protocols(cx)),
            ));
        }
        let Some(catalog) = self.presets.data() else {
            return body.child(pane::loading(theme));
        };
        let mut initial = true;
        for preset in catalog.presets.iter().filter(|p| {
            p.group == self.group()
                && p.display_name.to_lowercase().contains(query)
                && [llm::ProviderScope::Personal, llm::ProviderScope::Global]
                    .iter()
                    .any(|scope| offered(p, data, *scope))
        }) {
            if initial {
                body = body.child(pane::section(tt("speech.providers.add"), theme));
                initial = false;
            }
            let id = preset.id.clone();
            body = body.child(
                list_action(
                    pane::item(gpui::SharedString::from(format!("offer-{id}")), theme),
                    theme,
                )
                .child(pane::caption(
                    preset.display_name.clone(),
                    preset.description.clone(),
                    theme,
                ))
                .child(icon("plus", 14., theme.muted))
                .on_click(
                    cx.listener(move |this, _, window, cx| this.open_preset(&id, window, cx)),
                ),
            );
        }
        body.when(empty && initial, |body| {
            body.child(pane::empty(
                "search",
                tt("providers.search.noMatches"),
                "",
                theme,
            ))
        })
    }

    fn open_preset(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        let Some((preset, data)) = self.offering(id) else {
            return;
        };
        let Some(scope) = [llm::ProviderScope::Personal, llm::ProviderScope::Global]
            .into_iter()
            .find(|scope| offered(preset, data, *scope))
        else {
            return;
        };
        let mut fields = HashMap::new();
        let mut watches = Vec::new();
        let mut add = |name: &str, hint: &str, initial: &str| {
            if fields.contains_key(name) {
                return;
            }
            let input = cx.new(|cx| {
                let mut input = if name == "api_key" {
                    TextInput::password(hint.to_owned(), window, cx)
                } else {
                    TextInput::single_line(hint.to_owned(), window, cx)
                };
                input.set_value(initial, window, cx);
                input
            });
            watches.push(cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify()));
            fields.insert(name.to_owned(), input);
        };
        for field in &preset.fields {
            add(
                &field.name,
                &field.placeholder,
                if field.name == "base_url" && preset.group != "search" {
                    &preset.base_url
                } else {
                    ""
                },
            );
        }
        for option in preset.options.iter().filter(|_| !preset.cloud.is_empty()) {
            add(&option.name, &option.placeholder, &option.default_value);
        }
        self.form = Some(Form::Preset(PresetForm {
            id: id.into(),
            scope,
            fields,
            _watch: watches,
        }));
        cx.notify();
    }

    pub(super) fn preset_fields(
        &self,
        mut body: Stateful<Div>,
        form: &PresetForm,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> (Stateful<Div>, &'static str, bool) {
        let label = tt("speech.providers.add");
        let Some((preset, data)) = self.offering(&form.id) else {
            return (body, label, false);
        };
        let global = form.scope == llm::ProviderScope::Global;
        let other = if global {
            llm::ProviderScope::Personal
        } else {
            llm::ProviderScope::Global
        };
        body = body
            .child(Self::header(
                "box",
                &preset.display_name,
                &preset.description,
                theme,
            ))
            .child(pane::setting(
                tt("providers.scope.global"),
                pane::switch("share", tt("providers.scope.global"), global, theme)
                    .disabled(!offered(preset, data, other))
                    .on_click(cx.listener(move |this, _, window, cx| {
                        let Some(Form::Preset(form)) = &mut this.form else {
                            return;
                        };
                        form.scope = other;
                        if let Some(mode) = form.fields.get("credential_mode")
                            && let Some(option) = this
                                .presets
                                .data()
                                .and_then(|d| d.presets.iter().find(|p| p.id == form.id))
                                .and_then(|p| {
                                    p.options.iter().find(|o| o.name == "credential_mode")
                                })
                        {
                            mode.update(cx, |input, cx| {
                                input.set_value(option.default_value.clone(), window, cx)
                            });
                        }
                        cx.notify();
                    })),
                theme,
            ));
        let mode = form.value("credential_mode", cx).to_owned();
        for field in preset
            .fields
            .iter()
            .filter(|field| applies(&field.modes, &mode))
        {
            if let Some(input) = form.fields.get(&field.name) {
                body = body.child(pane::field(field.label.clone(), input.clone(), theme));
            }
        }
        for (index, spec) in preset
            .options
            .iter()
            .filter(|option| !preset.cloud.is_empty() && applies(&option.modes, &mode))
            .enumerate()
        {
            let Some(input) = form.fields.get(&spec.name) else {
                continue;
            };
            if spec.kind != "select" {
                body = body.child(pane::field(spec.label.clone(), input.clone(), theme));
                continue;
            }
            let current = form.value(&spec.name, cx).to_owned();
            let choices = spec
                .choices
                .iter()
                .filter(|choice| global || !choice.global_only);
            let title = choices
                .clone()
                .find(|choice| choice.value == current)
                .map(|choice| choice.label.clone())
                .unwrap_or_default();
            let menu = pane::select_menu(("preset-option", index), title, theme).items(
                choices.map(|choice| {
                    let input = input.clone();
                    let value = choice.value.clone();
                    harness_ui::menu_item(choice.label.clone())
                        .selected(current == value)
                        .on_click(move |_, window, cx| {
                            input.update(cx, |input, cx| input.set_value(value.clone(), window, cx))
                        })
                }),
            );
            body = body.child(pane::setting(spec.label.clone(), menu, theme));
        }
        body = body.children(Self::get_key(&preset.key_url, theme));
        (body, label, form.accepts(preset, cx))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_models_require_admin_scope_and_existing_connections_are_not_replaced() {
        let mut data = llm::ListProvidersResponse::default();
        let mut preset = llm::ProviderPreset {
            id: "example".into(),
            group: "llm".into(),
            local: true,
            ..Default::default()
        };
        assert!(!offered(&preset, &data, llm::ProviderScope::Personal));
        assert!(!offered(&preset, &data, llm::ProviderScope::Global));
        data.can_manage_global = true;
        assert!(offered(&preset, &data, llm::ProviderScope::Global));
        preset.group = "search".into();
        assert!(offered(&preset, &data, llm::ProviderScope::Personal));
        data.providers.push(llm::Provider {
            preset_id: preset.id.clone(),
            scope: llm::ProviderScope::Personal as i32,
            ..Default::default()
        });
        assert!(!offered(&preset, &data, llm::ProviderScope::Personal));
    }
}
