use gpui::{
    App, Context, Div, Entity, Focusable, KeyDownEvent, Subscription, Window, prelude::*, px,
};
use harness_input::{Changed, Confirmation, Placeholder, Submit, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, button, column, pane, row};
use harness_wire::harness::library::v1::{Artifact, DeleteArtifactRequest, UpdateArtifactRequest};

use super::Gallery;

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Edit {
    Rename,
    Delete,
}

pub(super) enum Editor {
    Rename {
        field: Entity<TextInput>,
        _change: Subscription,
        _submit: Subscription,
    },
    Delete(Confirmation),
}

impl Editor {
    fn valid(&self, item: &Artifact, cx: &App) -> bool {
        match self {
            Self::Rename { field, .. } => {
                let input = field.read(cx);
                !input.composing() && can_submit(item, Edit::Rename, input.value())
            }
            Self::Delete(confirmation) => {
                confirmation.valid(cx) && can_submit(item, Edit::Delete, confirmation.target())
            }
        }
    }
}

// Match the browser input's maxlength in UTF-16 code units.
fn too_long(title: &str) -> bool {
    title.encode_utf16().count() > 200
}

fn can_submit(item: &Artifact, mode: Edit, value: &str) -> bool {
    if !item.mine || value.trim().is_empty() {
        return false;
    }
    match mode {
        Edit::Rename => !too_long(value) && item.title != value.trim(),
        Edit::Delete => Confirmation::matches(value, &item.title),
    }
}

impl Gallery {
    pub(super) fn start_edit(
        &mut self,
        id: &str,
        mode: Edit,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some(item) = self.owner(id) else { return };
        if self.busy() || self.editor.is_some() {
            return;
        }
        let editor = match mode {
            Edit::Delete => Editor::Delete(Confirmation::new(item.title.clone(), window, cx)),
            Edit::Rename => {
                let field = cx.new(|cx| {
                    let mut field = TextInput::single_line(
                        Placeholder::Localized(|| tt("artifacts.editor.title")),
                        window,
                        cx,
                    );
                    field.set_value(item.title.clone(), window, cx);
                    field
                });
                field.read(cx).focus_handle(cx).focus(window);
                let change = cx.subscribe(&field, |_, _, _: &Changed, cx| cx.notify());
                Editor::Rename {
                    field: field.clone(),
                    _change: change,
                    _submit: cx.subscribe(&field, |this, _, _: &Submit, cx| this.submit(cx)),
                }
            }
        };
        self.clear_feedback();
        self.editor = Some((id.to_owned(), editor));
        cx.notify();
    }

    fn dismiss(&mut self, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        self.editor = None;
        self.clear_feedback();
        cx.notify();
    }

    pub(super) fn editor(
        &self,
        item: &Artifact,
        editor: &Editor,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Div {
        let enabled = !self.busy() && editor.valid(item, cx);
        let (control, action, color) = match editor {
            Editor::Rename { field, .. } => (
                pane::field(tt("artifacts.editor.title"), field.clone(), theme)
                    .when(too_long(field.read(cx).value()), |view| {
                        view.child(pane::error(tt("artifacts.editor.titleTooLong"), theme))
                    }),
                tt("common.action.save"),
                theme.strong,
            ),
            Editor::Delete(confirmation) => (
                column()
                    .gap(px(6.))
                    .text_color(theme.bad)
                    .child(tt("artifacts.delete.confirmHint"))
                    .child(confirmation.field(theme)),
                tt("artifacts.delete.permanent"),
                theme.bad,
            ),
        };
        column()
            .gap(px(6.))
            .p(px(12.))
            .on_key_down(cx.listener(|this, event: &KeyDownEvent, _, cx| {
                if event.keystroke.key == "escape" {
                    this.dismiss(cx);
                    cx.stop_propagation();
                }
            }))
            .child(pane::section(item.title.clone(), theme))
            .flex_none()
            .child(control)
            .child(
                row()
                    .gap(px(8.))
                    .child(
                        button("cancel", tt("common.action.cancel"), theme)
                            .disabled(self.busy())
                            .on_click(cx.listener(|this, _, _, cx| this.dismiss(cx))),
                    )
                    .child(
                        button("save", action, theme)
                            .disabled(!enabled)
                            .color(color)
                            .on_click(cx.listener(|this, _, _, cx| this.submit(cx))),
                    ),
            )
    }

    fn submit(&mut self, cx: &mut Context<Self>) {
        let Some((id, editor)) = self.editor.as_ref() else {
            return;
        };
        let Some(item) = self.owner(id) else {
            return;
        };
        if self.busy() || !editor.valid(item, cx) {
            return;
        }
        let id = item.id.clone();
        if let Editor::Rename { field, .. } = editor {
            let value = field.read(cx).value();
            self.update(
                UpdateArtifactRequest {
                    id,
                    title: Some(value.trim().to_owned()),
                    ..Default::default()
                },
                cx,
            );
            return;
        }
        self.clear_feedback();
        let service = self.ctx.service.clone();
        self.save.load_then(
            cx,
            |this| &mut this.save,
            async move {
                service
                    .delete_artifact(DeleteArtifactRequest { id })
                    .await?;
                Ok(())
            },
            |this, cx| {
                this.select(None, cx);
                this.request.page_token.clear();
                this.load(cx);
            },
        );
    }

    pub(super) fn update(&mut self, request: UpdateArtifactRequest, cx: &mut Context<Self>) {
        if self.busy() || self.owner(&request.id).is_none() {
            return;
        }
        self.clear_feedback();
        let service = self.ctx.service.clone();
        self.save.load_then(
            cx,
            |this| &mut this.save,
            async move {
                service.update_artifact(request).await?;
                Ok(())
            },
            |this, cx| {
                this.select(this.selection.clone(), cx);
                this.load(cx);
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn destructive_confirmation_requires_exact_owned_title() {
        let mut item = Artifact {
            title: "Report".into(),
            ..Default::default()
        };
        assert!(!can_submit(&item, Edit::Delete, "Report"));
        assert!(!can_submit(&item, Edit::Rename, "New title"));
        item.mine = true;
        for typed in ["", "Report ", "report", "Rep"] {
            assert!(!can_submit(&item, Edit::Delete, typed));
        }
        assert!(can_submit(&item, Edit::Delete, "Report"));
        assert!(!can_submit(&item, Edit::Rename, " Report "));
        assert!(!can_submit(&item, Edit::Rename, " "));
        assert!(can_submit(&item, Edit::Rename, "New title"));
        assert!(can_submit(&item, Edit::Rename, &"🙂".repeat(100)));
        assert!(!can_submit(&item, Edit::Rename, &"🙂".repeat(101)));
    }
}
