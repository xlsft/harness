use super::{
    Styles,
    catalog::{conflict, request},
};
use gpui::{Context, Entity, Focusable, Subscription, Window, div, prelude::*, px};
use harness_input::{Confirmation, Submit, TextInput};
use harness_locales::tt;
use harness_ui::{Modal, Theme, button, column, menu_item, modal, pane, row};
use harness_wire::harness::{
    common::v1::Scope,
    sync::v1::{
        DeleteDocumentRequest, Document, DocumentKind, change::Change, delete_document_response,
    },
};

pub(super) struct Editor {
    original: Option<Document>,
    scope: Scope,
    name: Entity<TextInput>,
    content: Entity<TextInput>,
    confirmation: Option<Confirmation>,
    _changes: [Subscription; 3],
}

impl Styles {
    pub(super) fn edit(&mut self, id: Option<&str>, window: &mut Window, cx: &mut Context<Self>) {
        if self.save.loading() || self.editor.is_some() {
            return;
        }
        let original = match id {
            None => None,
            Some(id) => {
                let Some(document) = self.catalog.styles(self.scope).find(|d| d.id == id) else {
                    return;
                };
                Some(document.clone())
            }
        };
        let name = cx.new(|cx| TextInput::single_line("", window, cx));
        let content = cx.new(|cx| {
            let mut field = TextInput::new("", window, cx).submit_on_modifier();
            if let Some(document) = &original {
                field.set_value(document.content.clone(), window, cx);
            }
            field
        });
        self.editor = Some(Editor {
            scope: original.as_ref().map_or(self.scope, Document::scope),
            original,
            confirmation: None,
            _changes: [
                cx.observe(&name, |_, _, cx| cx.notify()),
                cx.observe(&content, |_, _, cx| cx.notify()),
                cx.subscribe(&content, |this, _, _: &Submit, cx| this.submit(cx)),
            ],
            name,
            content,
        });
        self.saved = false;
        self.save.clear();
        cx.notify();
    }

    fn valid(&self, editor: &Editor, cx: &Context<Self>) -> bool {
        let field = editor.name.read(cx);
        let content = editor.content.read(cx);
        self.editable(editor.scope)
            && !self.save.loading()
            && editor.confirmation.is_none()
            && !field.composing()
            && !content.composing()
            && !content.value().trim().is_empty()
            && match &editor.original {
                Some(doc) => doc.content != content.value(),
                None => self.catalog.unique(field.value()),
            }
    }

    fn submit(&mut self, cx: &mut Context<Self>) {
        let Some(editor) = self.editor.as_ref().filter(|e| self.valid(e, cx)) else {
            return;
        };
        let key = editor.original.as_ref().map_or_else(
            || editor.name.read(cx).value().trim(),
            |doc| doc.key.as_str(),
        );
        let draft = request(
            editor.original.as_ref(),
            editor.scope,
            DocumentKind::OutputStyle,
            key,
            editor.content.read(cx).value().to_owned(),
        );
        self.put(draft, cx);
    }

    fn remove(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(editor) = &self.editor else {
            return;
        };
        let Some(document) = &editor.original else {
            return;
        };
        if self.save.loading()
            || !self.editable(document.scope())
            || self.catalog.in_use(&document.key)
            || document.version <= 0
        {
            return;
        }
        let Some(confirmation) = &editor.confirmation else {
            let confirmation = Confirmation::new(document.key.clone(), window, cx);
            if let Some(editor) = self.editor.as_mut() {
                editor.confirmation = Some(confirmation);
            }
            cx.notify();
            return;
        };
        if !confirmation.valid(cx) {
            return;
        }
        let service = self.ctx.service.clone();
        let request = DeleteDocumentRequest {
            id: document.id.clone(),
            base_version: Some(document.version),
        };
        self.commit(
            async move {
                match service.delete_document(request).await?.result {
                    Some(delete_document_response::Result::Tombstone(item)) => {
                        Ok(Change::Tombstone(item))
                    }
                    _ => Err(conflict()),
                }
            },
            cx,
        );
    }

    pub(super) fn dialog(&self, editor: &Editor, theme: Theme, cx: &Context<Self>) -> Modal {
        let busy = self.save.loading();
        let title = editor.original.as_ref().map_or_else(
            || tt("settings.styles.add").to_owned(),
            |doc| doc.key.clone(),
        );
        let mut dialog =
            modal("style-dialog", title, theme).on_dismiss(cx.listener(|this, _, _, cx| {
                if !this.save.loading() {
                    this.editor = None;
                    this.save.clear();
                    cx.notify();
                }
            }));
        if busy {
            return dialog.child(pane::loading(theme));
        }
        if let Some(error) = self.save.error() {
            dialog = dialog.child(pane::error(error.to_owned(), theme));
        }
        if !self.editable(editor.scope) {
            return dialog.child(div().child(editor.content.read(cx).value().to_owned()));
        }
        let delete = |disabled| {
            button("style-delete", tt("common.action.delete"), theme)
                .color(theme.bad)
                .disabled(disabled)
                .on_click(cx.listener(|this, _, window, cx| this.remove(window, cx)))
        };
        if let Some(confirmation) = &editor.confirmation {
            return dialog
                .child(tt("settings.styles.removeWarning"))
                .child(confirmation.field(theme))
                .footer(delete(!confirmation.valid(cx)));
        }
        let mut fields = column().gap(px(12.));
        let focus = if editor.original.is_none() {
            fields = fields.child(pane::field(
                tt("common.field.name"),
                editor.name.clone(),
                theme,
            ));
            let name = editor.name.read(cx);
            if !name.composing()
                && !name.value().trim().is_empty()
                && !self.catalog.unique(name.value())
            {
                fields = fields.child(pane::error(tt("settings.styles.invalidName"), theme));
            }
            if self.admin() {
                let scopes = [
                    (Scope::User, tt("settings.styles.onlyMe")),
                    (Scope::Org, tt("settings.styles.everyone")),
                ];
                let label = scopes[usize::from(editor.scope == Scope::Org)].1;
                fields = fields.child(pane::setting(
                    tt("settings.styles.availableTo"),
                    pane::select_menu("style-scope", label, theme).items(scopes.map(
                        |(scope, label)| {
                            menu_item(label)
                                .selected(scope == editor.scope)
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    if let Some(editor) = this.editor.as_mut() {
                                        editor.scope = scope;
                                        cx.notify();
                                    }
                                }))
                        },
                    )),
                    theme,
                ));
            }
            name.focus_handle(cx)
        } else {
            editor.content.focus_handle(cx)
        };
        fields = fields.child(pane::field(
            tt("settings.styles.instructions"),
            editor.content.clone(),
            theme,
        ));
        let mut actions = row().gap(px(8.)).justify_end();
        if let Some(original) = &editor.original {
            if self.catalog.in_use(&original.key) {
                fields = fields.child(
                    div()
                        .text_color(theme.muted)
                        .child(tt("settings.styles.inUse")),
                );
            } else {
                actions = actions.child(delete(false));
            }
        }
        dialog.initial_focus(focus).child(fields).footer(
            actions.child(
                button("style-save", tt("common.action.save"), theme)
                    .primary()
                    .disabled(!self.valid(editor, cx))
                    .on_click(cx.listener(|this, _, _, cx| this.submit(cx))),
            ),
        )
    }
}

#[cfg(test)]
#[path = "editor/test/fixtures/flow.rs"]
mod flow;
