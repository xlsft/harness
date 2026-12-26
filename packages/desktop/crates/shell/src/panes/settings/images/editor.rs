use std::collections::BTreeSet;

use gpui::{Context, Div, Entity, Window, prelude::*, px};
use harness_input::TextInput;
use harness_locales::tt;
use harness_ui::{Theme, button, column, pane, row};
use harness_wire::harness::llm::v1::{
    AddImageModelRequest, ProviderScope, RoleList, UpdateImageModelRequest,
};

use super::Images;

pub(super) struct Editor {
    target: Target,
    display: Entity<TextInput>,
    roles: Option<BTreeSet<String>>,
}

enum Target {
    Add {
        provider: String,
        upstream: Entity<TextInput>,
    },
    Edit(String),
}

fn input(value: &str, window: &mut Window, cx: &mut Context<Images>) -> Entity<TextInput> {
    cx.new(|cx| {
        let mut field = TextInput::single_line("", window, cx);
        field.set_value(value.to_owned(), window, cx);
        field
    })
}

impl Images {
    pub(super) fn add_model(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(provider) = self
            .catalog
            .data()
            .and_then(|catalog| catalog.providers.iter().find(|p| p.id == id && p.editable))
        else {
            return;
        };
        self.edit = Some(Editor {
            target: Target::Add {
                provider: id.to_owned(),
                upstream: input("", window, cx),
            },
            display: input("", window, cx),
            roles: (provider.scope() == ProviderScope::Global).then(BTreeSet::new),
        });
        self.saving.clear();
        cx.notify();
    }

    pub(super) fn edit_model(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(model) = self
            .catalog
            .data()
            .and_then(|catalog| catalog.models.iter().find(|m| m.id == id && m.editable))
        else {
            return;
        };
        self.edit = Some(Editor {
            target: Target::Edit(id.to_owned()),
            display: input(&model.display_name, window, cx),
            roles: (!model.personal).then(|| model.roles.iter().cloned().collect()),
        });
        self.saving.clear();
        cx.notify();
    }

    fn submit(&mut self, cx: &mut Context<Self>) {
        let Some(edit) = &self.edit else { return };
        let display = edit.display.read(cx).value().trim().to_owned();
        let roles = edit
            .roles
            .as_ref()
            .map(|roles| roles.iter().cloned().collect());
        match &edit.target {
            Target::Add { provider, upstream } => {
                let upstream_model = upstream.read(cx).value().trim().to_owned();
                if upstream_model.is_empty() {
                    return;
                }
                let request = AddImageModelRequest {
                    provider_id: provider.clone(),
                    upstream_model,
                    display_name: display,
                    roles: roles.unwrap_or_default(),
                    ..Default::default()
                };
                let service = self.ctx.service.clone();
                self.save(
                    async move { service.add_image_model(request).await.map(|_| ()) },
                    cx,
                );
            }
            Target::Edit(id) => self.update(
                UpdateImageModelRequest {
                    model_id: id.clone(),
                    display_name: Some(display),
                    roles: roles.map(|roles| RoleList { roles }),
                    ..Default::default()
                },
                cx,
            ),
        }
    }

    pub(super) fn editor(&self, edit: &Editor, theme: Theme, cx: &Context<Self>) -> Div {
        let mut body = column().min_w_0().gap(px(8.));
        if let Target::Add { upstream, .. } = &edit.target {
            body = body.child(pane::field(
                tt("settings.images.modelId"),
                upstream.clone(),
                theme,
            ));
        }
        body = body.child(pane::field(
            tt("settings.images.display"),
            edit.display.clone(),
            theme,
        ));
        if let Some(selected) = &edit.roles
            && let Some(catalog) = self.catalog.data()
            && !catalog.roles.is_empty()
        {
            body = body.child(pane::section(tt("settings.images.roles"), theme));
            for (index, role) in catalog.roles.iter().enumerate() {
                let key = role.clone();
                body = body.child(pane::setting(
                    role.clone(),
                    pane::switch(
                        ("role", index),
                        role.clone(),
                        selected.contains(role),
                        theme,
                    )
                    .disabled(self.busy())
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if let Some(roles) = this.edit.as_mut().and_then(|edit| edit.roles.as_mut())
                        {
                            if !roles.remove(&key) {
                                roles.insert(key.clone());
                            }
                            cx.notify();
                        }
                    })),
                    theme,
                ));
            }
        }
        body.child(
            row()
                .gap(px(6.))
                .child(
                    button("cancel", tt("common.action.cancel"), theme)
                        .disabled(self.busy())
                        .on_click(cx.listener(|this, _, _, cx| {
                            this.edit = None;
                            this.saving.clear();
                            cx.notify();
                        })),
                )
                .child(
                    button("save", tt("common.action.save"), theme)
                        .primary()
                        .disabled(self.busy())
                        .on_click(cx.listener(|this, _, _, cx| this.submit(cx))),
                ),
        )
    }
}
