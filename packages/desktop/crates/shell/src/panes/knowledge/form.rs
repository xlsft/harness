use super::{
    Knowledge,
    draft::{self, Draft, MAX_CONTENT_BYTES},
};
use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, menu_item, pane, row};
use harness_wire::harness::common::v1::Scope;

fn visibility(scope: Scope) -> &'static str {
    if scope == Scope::Org {
        tt("settings.usage.all")
    } else {
        tt("common.visibility.private")
    }
}

impl Knowledge {
    fn creation_fields(&self, active: &Draft, cx: &Context<Self>) -> Div {
        let scopes = draft::scopes(self.available());
        let mut fields = row().flex_wrap().gap(px(8.)).flex_none();
        if scopes.len() > 1 {
            fields = fields.child(pane::setting(
                tt("knowledge.visibleTo"),
                pane::select_menu("knowledge-scope", visibility(active.scope)).items(
                    scopes.into_iter().map(|scope| {
                        menu_item(visibility(scope))
                            .selected(scope == active.scope)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                if let Some(draft) = &mut this.editor.active
                                    && draft.original.is_none()
                                {
                                    draft.scope = scope;
                                    cx.notify();
                                }
                            }))
                    }),
                ),
            ));
        }
        fields
            .child(
                button("import-knowledge", tt("knowledge.loadFile"))
                    .disabled(self.editor.busy())
                    .on_click(cx.listener(|this, _, window, cx| this.import(window, cx))),
            )
            .when(!active.filename.is_empty(), |v| {
                v.child(active.filename.clone())
            })
    }

    pub(super) fn editor_view(&self, active: &Draft, cx: &Context<Self>) -> Div {
        if self.editor.saving_current() {
            return pane::loading();
        }
        let theme = Theme::current();
        let too_large = active.body.read(cx).value().len() > MAX_CONTENT_BYTES;
        let unavailable =
            self.editor.busy() || self.editor.file.loading() || self.document.loading();
        let valid_scope =
            active.original.is_some() || draft::scopes(self.available()).contains(&active.scope);
        let mut editor = column()
            .flex_none()
            .gap(px(10.))
            .border_1()
            .border_color(theme.line)
            .p(px(14.))
            .child(active.title.clone());
        if let Some(source) = active.document().and_then(|doc| doc.source.as_ref()) {
            editor = editor.child(format_tt("issues.board.source", &[&source.name]));
        }
        if active.original.is_none() {
            editor = editor.child(self.creation_fields(active, cx));
        }
        let mut actions = row()
            .gap(px(8.))
            .flex_none()
            .child(
                button("knowledge-save", tt("common.action.save"))
                    .primary()
                    .disabled(unavailable || too_large || !valid_scope)
                    .on_click(cx.listener(|this, _, _, cx| this.commit(false, cx))),
            )
            .child(
                button("knowledge-cancel", tt("common.action.cancel"))
                    .on_click(cx.listener(|this, _, _, cx| this.close_editor(cx))),
            );
        if active.original.is_some() {
            let label = if active.confirming {
                tt("artifacts.delete.permanent")
            } else {
                tt("common.action.delete")
            };
            actions = actions.child(div().flex_1()).child(
                button("knowledge-delete", label)
                    .color(theme.bad)
                    .disabled(unavailable)
                    .on_click(cx.listener(|this, _, _, cx| this.commit(true, cx))),
            );
        }
        editor
            .child(active.body.clone())
            .when(too_large, |v| {
                v.child(pane::error(tt("knowledge.tooLarge")))
            })
            .child(actions)
    }
}
