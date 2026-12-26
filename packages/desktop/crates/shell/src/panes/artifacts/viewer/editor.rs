use gpui::{App, Context, Div, Entity, Focusable, Subscription, Window, prelude::*, px};
use harness_input::{Changed, Confirmation, Placeholder, TextInput};
use harness_locales::tt;
use harness_ui::{Menu, Theme, button, column, icon, menu, menu_item, pane, row, tooltip};
use harness_wire::harness::library::v1::{
    Artifact, ArtifactVisibility, DeleteArtifactRequest, UpdateArtifactRequest,
};

use super::Gallery;

#[derive(Clone, Copy, PartialEq)]
enum Edit {
    Rename,
    Delete,
}

pub(in crate::panes::artifacts) enum Editor {
    Rename {
        field: Entity<TextInput>,
        _change: Subscription,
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

fn can_submit(item: &Artifact, mode: Edit, value: &str) -> bool {
    if !item.mine || value.trim().is_empty() {
        return false;
    }
    match mode {
        Edit::Rename => item.title != value.trim(),
        Edit::Delete => Confirmation::matches(value, &item.title),
    }
}

impl Gallery {
    pub(super) fn actions(&self, item: &Artifact, theme: Theme, cx: &mut Context<Self>) -> Menu {
        let trigger = row()
            .id("actions-trigger")
            .size(px(26.))
            .justify_center()
            .tooltip(tooltip(tt("artifacts.editor.actions")))
            .child(icon("more", 16., theme.text));
        let current = item.visibility();
        let mut actions = menu("artifact-actions", trigger, theme)
            .disabled(self.busy() || self.editor.is_some())
            .item(menu_item(tt("common.action.rename")).icon("edit").on_click(
                cx.listener(|this, _, window, cx| this.start_edit(Edit::Rename, window, cx)),
            ))
            .separator()
            .items(
                [
                    (
                        ArtifactVisibility::Private,
                        tt("artifacts.visibility.private"),
                        tt("common.visibility.private"),
                    ),
                    (
                        ArtifactVisibility::Shared,
                        tt("artifacts.access.organization"),
                        tt("artifacts.access.organizationHint"),
                    ),
                    (
                        ArtifactVisibility::Public,
                        tt("artifacts.access.public"),
                        tt("artifacts.access.publicHint"),
                    ),
                ]
                .map(|(visibility, label, hint)| {
                    let request = UpdateArtifactRequest {
                        id: item.id.clone(),
                        visibility: Some(visibility as i32),
                        ..Default::default()
                    };
                    menu_item(label)
                        .description(hint)
                        .selected(visibility == current)
                        .disabled(visibility == current)
                        .confirm(tt("artifacts.access.confirm"))
                        .on_click(
                            cx.listener(move |this, _, _, cx| this.update(request.clone(), cx)),
                        )
                }),
            );
        if current == ArtifactVisibility::Public {
            let request = UpdateArtifactRequest {
                id: item.id.clone(),
                visibility: Some(ArtifactVisibility::Public as i32),
                indexable: Some(!item.indexable),
                ..Default::default()
            };
            actions = actions.item(
                menu_item(tt("artifacts.access.indexable"))
                    .selected(item.indexable)
                    .description(tt("artifacts.access.indexableHint"))
                    .confirm(tt("artifacts.access.confirm"))
                    .on_click(cx.listener(move |this, _, _, cx| this.update(request.clone(), cx))),
            );
        }
        actions.separator().item(
            menu_item(tt("common.action.delete"))
                .icon("trash")
                .danger()
                .on_click(
                    cx.listener(|this, _, window, cx| this.start_edit(Edit::Delete, window, cx)),
                ),
        )
    }

    fn owner(&self) -> Option<&Artifact> {
        self.details
            .data()?
            .artifact
            .as_ref()
            .filter(|item| item.mine)
    }

    fn start_edit(&mut self, mode: Edit, window: &mut Window, cx: &mut Context<Self>) {
        let Some(item) = self.owner() else { return };
        if self.busy() {
            return;
        }
        self.editor = Some(match mode {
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
                    field,
                    _change: change,
                }
            }
        });
        self.save.clear();
        cx.notify();
    }

    pub(super) fn editor(&self, item: &Artifact, theme: Theme, cx: &mut Context<Self>) -> Div {
        let Some(editor) = self.editor.as_ref() else {
            return column();
        };
        let enabled = !self.busy() && editor.valid(item, cx);
        let (control, action, color) = match editor {
            Editor::Rename { field, .. } => (
                pane::field(tt("artifacts.editor.title"), field.clone(), theme),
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
            .flex_none()
            .child(control)
            .child(
                row()
                    .gap(px(8.))
                    .child(
                        button("cancel", tt("common.action.cancel"), theme)
                            .disabled(self.busy())
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.editor = None;
                                this.save.clear();
                                cx.notify();
                            })),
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
        let (Some(item), Some(editor)) = (self.owner(), self.editor.as_ref()) else {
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

    fn update(&mut self, request: UpdateArtifactRequest, cx: &mut Context<Self>) {
        if self.busy() || self.owner().is_none_or(|item| item.id != request.id) {
            return;
        }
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
    }
}
