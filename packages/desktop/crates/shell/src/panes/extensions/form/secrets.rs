use super::{Extensions, Form, values};
use gpui::{App, Context, Div, Entity, Subscription, Window, prelude::*, px};
use harness_input::{Changed, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, button, column, pane, row};
use harness_wire::harness::mcp::v1::SecretChanges;

struct Secret {
    name: Entity<TextInput>,
    value: Entity<TextInput>,
    _watch: [Subscription; 2],
}

#[derive(Default)]
pub(super) struct Secrets {
    fields: Vec<Secret>,
    remove: Vec<String>,
}

impl Secrets {
    pub(super) fn add(&mut self, name: &str, window: &mut Window, cx: &mut Context<Extensions>) {
        let name = cx.new(|cx| {
            let mut field = TextInput::single_line(tt("extensions.server.secretName"), window, cx);
            field.set_value(name, window, cx);
            field
        });
        let value =
            cx.new(|cx| TextInput::password(tt("extensions.server.secretValue"), window, cx));
        let watch =
            [&name, &value].map(|field| cx.subscribe(field, |_, _, _: &Changed, cx| cx.notify()));
        self.fields.push(Secret {
            name,
            value,
            _watch: watch,
        });
    }

    pub(super) fn changes(&self, cx: &App) -> Option<SecretChanges> {
        let mut changes = SecretChanges {
            remove: self.remove.clone(),
            ..Default::default()
        };
        for field in &self.fields {
            let key = field.name.read(cx);
            let value = field.value.read(cx);
            let name = key.value().trim();
            if key.composing()
                || value.composing()
                || !values::secret_name(name)
                || value.value().is_empty()
                || self.remove.iter().any(|entry| entry == name)
                || changes.set.contains_key(name)
            {
                return None;
            }
            changes
                .set
                .insert(name.to_owned(), value.value().to_owned());
        }
        Some(changes)
    }
}

impl Extensions {
    pub(super) fn secret_fields(&self, form: &Form, theme: Theme, cx: &Context<Self>) -> Div {
        let busy = self.save.loading();
        let mut view = column().gap(px(6.)).flex_none();
        for (index, stored) in form.base.secrets.iter().enumerate() {
            let name = stored.name.clone();
            let removing = form.secrets.remove.contains(&name);
            let label = if removing {
                tt("extensions.server.keep")
            } else {
                tt("common.action.remove")
            };
            view = view.child(pane::setting(
                name.clone(),
                button(("secret-toggle", index), label, theme)
                    .disabled(busy)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if let Some(form) = &mut this.form {
                            if removing {
                                form.secrets.remove.retain(|s| s != &name);
                            } else {
                                form.secrets.remove.push(name.clone());
                            }
                            cx.notify();
                        }
                    })),
                theme,
            ));
        }
        for (index, field) in form.secrets.fields.iter().enumerate() {
            view = view.child(
                row()
                    .gap(px(6.))
                    .child(field.name.clone())
                    .child(field.value.clone())
                    .child(
                        button(("secret-remove", index), tt("common.action.remove"), theme)
                            .disabled(busy)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                if let Some(form) = &mut this.form
                                    && index < form.secrets.fields.len()
                                {
                                    form.secrets.fields.remove(index);
                                    cx.notify();
                                }
                            })),
                    ),
            );
        }
        view.child(
            button("secret-add", tt("extensions.server.addSecret"), theme)
                .disabled(busy)
                .on_click(cx.listener(|this, _, window, cx| {
                    if let Some(form) = &mut this.form {
                        form.secrets.add("", window, cx);
                        cx.notify();
                    }
                })),
        )
    }
}
