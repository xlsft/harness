//! User, device and administrator choices for the image generation tool.
mod editor;
mod local;

use gpui::{AnyView, App, Context, Div, Render, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, icon_button, menu, menu_item, pane, row};
use harness_wire::harness::{
    agent::v1::{
        DeviceSettings, ListLocalProvidersResponse, UpdateUserPreferencesRequest, UserPreferences,
    },
    llm::v1::{
        GetImageSettingsRequest, GetImageSettingsResponse, ImageModel, RemoveImageModelRequest,
        SetImageDefaultRequest, UpdateImageModelRequest,
    },
};

use super::{Pane, PaneContext, Resource};

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let mut pane = Images {
            ctx,
            catalog: Resource::default(),
            preferences: Resource::default(),
            saving: Resource::default(),
            device: Resource::default(),
            local: Resource::default(),
            edit: None,
        };
        pane.load(cx);
        pane
    })
    .into()
}

struct Images {
    ctx: PaneContext,
    catalog: Resource<GetImageSettingsResponse>,
    preferences: Resource<UserPreferences>,
    device: Resource<DeviceSettings>,
    local: Resource<ListLocalProvidersResponse>,
    saving: Resource<()>,
    edit: Option<editor::Editor>,
}

fn label(model: &ImageModel) -> &str {
    if model.display_name.is_empty() {
        &model.id
    } else {
        &model.display_name
    }
}

fn eligible(model: &ImageModel, global: bool) -> bool {
    model.enabled
        && if global {
            !model.personal
        } else {
            model.usable
        }
}

impl Images {
    fn load(&mut self, cx: &mut Context<Self>) {
        self.reload(cx);
        let service = self.ctx.service.clone();
        self.preferences
            .refresh(cx, |this| &mut this.preferences, async move {
                service.preferences(None).await
            });
        self.load_local(cx);
    }

    fn reload(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.catalog
            .refresh(cx, |this| &mut this.catalog, async move {
                service.get_image_settings(GetImageSettingsRequest {}).await
            });
    }

    fn busy(&self) -> bool {
        self.saving.loading()
            || self.catalog.loading()
            || self.preferences.loading()
            || self.device.loading()
    }

    fn save(
        &mut self,
        change: impl Future<Output = Result<(), String>> + 'static,
        cx: &mut Context<Self>,
    ) {
        if self.busy() {
            return;
        }
        self.saving.load_then(
            cx,
            |this| &mut this.saving,
            change,
            |this, cx| {
                this.edit = None;
                this.reload(cx);
            },
        );
    }

    fn choose(&mut self, id: &str, global: bool, cx: &mut Context<Self>) {
        let Some(catalog) = self.catalog.data() else {
            return;
        };
        if self.busy()
            || global && !catalog.can_manage
            || !id.is_empty()
                && !catalog
                    .models
                    .iter()
                    .any(|model| model.id == id && eligible(model, global))
        {
            return;
        }
        let service = self.ctx.service.clone();
        let model_id = id.to_owned();
        if global {
            self.save(
                async move {
                    service
                        .set_image_default(SetImageDefaultRequest { model_id })
                        .await
                        .map(|_| ())
                },
                cx,
            );
        } else {
            self.preferences
                .refresh(cx, |this| &mut this.preferences, async move {
                    service
                        .preferences(Some(UpdateUserPreferencesRequest {
                            image_model: Some(model_id),
                            ..Default::default()
                        }))
                        .await
                });
        }
    }

    fn picker(
        &self,
        catalog: &GetImageSettingsResponse,
        personal: Option<&str>,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let global = personal.is_none();
        let id = personal.unwrap_or(&catalog.default_model);
        let fallback = if global {
            tt("settings.images.noDefault")
        } else {
            tt("settings.search.inherit")
        };
        let current = catalog
            .models
            .iter()
            .find(|m| m.id == id)
            .map(label)
            .unwrap_or(fallback);
        let menu = pane::select_menu(
            if global { "server" } else { "personal" },
            current.to_owned(),
            theme,
        )
        .disabled(self.busy())
        .items(
            std::iter::once(("", fallback))
                .chain(
                    catalog
                        .models
                        .iter()
                        .filter(|model| eligible(model, global))
                        .map(|model| (model.id.as_str(), label(model))),
                )
                .map(|(key, name)| {
                    let item = menu_item(name.to_owned()).selected(key == id);
                    let item = if global {
                        item.confirm(tt("settings.search.confirmGlobal"))
                    } else {
                        item
                    };
                    let key = key.to_owned();
                    item.on_click(cx.listener(move |this, _, _, cx| this.choose(&key, global, cx)))
                }),
        );
        pane::setting(
            if global {
                tt("settings.search.server")
            } else {
                tt("settings.images.personal")
            },
            menu,
            theme,
        )
    }

    fn remove(&mut self, model_id: String, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.save(
            async move {
                service
                    .remove_image_model(RemoveImageModelRequest { model_id })
                    .await
                    .map(|_| ())
            },
            cx,
        );
    }

    fn update(&mut self, patch: UpdateImageModelRequest, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.save(
            async move { service.update_image_model(patch).await.map(|_| ()) },
            cx,
        );
    }

    fn model(&self, index: usize, model: &ImageModel, theme: Theme, cx: &Context<Self>) -> Div {
        let trailing = row().gap(px(4.)).when(model.editable, |controls| {
            let enabled = model.enabled;
            let toggle = model.id.clone();
            let remove = model.id.clone();
            let edit = model.id.clone();
            controls
                .child(
                    pane::switch(("enabled", index), label(model).to_owned(), enabled, theme)
                        .disabled(self.busy())
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.update(
                                UpdateImageModelRequest {
                                    model_id: toggle.clone(),
                                    enabled: Some(!enabled),
                                    ..Default::default()
                                },
                                cx,
                            )
                        })),
                )
                .child(
                    menu(
                        ("options", index),
                        icon_button(
                            ("more", index),
                            "more",
                            tt("settings.images.options"),
                            theme,
                        ),
                        theme,
                    )
                    .disabled(self.busy())
                    .item(menu_item(tt("settings.images.edit")).icon("edit").on_click(
                        cx.listener(move |this, _, window, cx| this.edit_model(&edit, window, cx)),
                    ))
                    .item(
                        menu_item(tt("common.action.remove"))
                            .danger()
                            .confirm(tt("settings.images.confirmRemove"))
                            .on_click(
                                cx.listener(move |this, _, _, cx| this.remove(remove.clone(), cx)),
                            ),
                    ),
                )
        });
        pane::setting(
            format!("{} · {}", label(model), model.provider_name),
            trailing,
            theme,
        )
    }
}

impl Render for Images {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let mut body = pane::body("images-settings", theme)
            .child(pane::section(tt("settings.images.title"), theme));
        if let Some(error) = self
            .catalog
            .error()
            .or(self.preferences.error())
            .or(self.local.error())
            .or(self.device.error())
        {
            body = body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        if let Some(error) = self.saving.error() {
            body = body.child(div().text_color(theme.bad).child(error.to_owned()));
        }
        if let Some(edit) = &self.edit {
            return body.child(self.editor(edit, theme, cx));
        }
        if let Some(picker) = self.local_picker(theme, cx) {
            body = body.child(picker)
        }
        let Some(catalog) = self.catalog.data() else {
            return body.when(self.catalog.loading(), |body| {
                body.child(pane::loading(theme))
            });
        };
        if let Some(prefs) = self.preferences.data() {
            body = body.child(self.picker(catalog, Some(&prefs.image_model), theme, cx));
        }
        if catalog.can_manage {
            body = body.child(self.picker(catalog, None, theme, cx));
        }
        body = body.children(
            catalog
                .models
                .iter()
                .enumerate()
                .map(|(index, model)| self.model(index, model, theme, cx)),
        );
        for (index, provider) in catalog.providers.iter().filter(|p| p.editable).enumerate() {
            let id = provider.id.clone();
            body = body.child(
                button(
                    ("add-provider-model", index),
                    format_tt("settings.images.add", &[&provider.display_name]),
                    theme,
                )
                .disabled(self.busy())
                .on_click(cx.listener(move |this, _, window, cx| this.add_model(&id, window, cx))),
            );
        }
        body.child(
            button("manage", tt("workspace.pane.providers"), theme).on_click(cx.listener(
                |this, _, window, cx| this.ctx.open_target(Pane::Providers, "image", window, cx),
            )),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn device_and_personal_models_do_not_become_shared_defaults() {
        let mut model = ImageModel {
            enabled: true,
            personal: true,
            usable: true,
            ..Default::default()
        };
        assert!(eligible(&model, false));
        assert!(!eligible(&model, true));
        model.personal = false;
        model.usable = false;
        assert!(!eligible(&model, false));
        assert!(eligible(&model, true));
        model.enabled = false;
        assert!(!eligible(&model, true));
    }
}
