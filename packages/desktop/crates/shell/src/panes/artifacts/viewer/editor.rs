use gpui::{Context, Div, Entity, Focusable, Subscription, Window, prelude::*, px};
use harness_input::{Changed, TextInput};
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

pub(in crate::panes::artifacts) struct Editor {
    mode: Edit,
    field: Entity<TextInput>,
    _change: Subscription,
}

fn can_submit(item: &Artifact, mode: Edit, value: &str) -> bool {
    if !item.mine || value.trim().is_empty() {
        return false;
    }
    match mode {
        Edit::Rename => item.title != value.trim(),
        Edit::Delete => item.title == value,
    }
}

impl Gallery {
    pub(super) fn actions(&self, item: &Artifact, theme: Theme, cx: &mut Context<Self>) -> Menu {
        let trigger = row()
            .id("actions-trigger")
            .size(px(26.))
            .justify_center()
            .tooltip(tooltip(tt("Artifact actions")))
            .child(icon("more", 16., theme.text));
        let current = item.visibility();
        let mut actions = menu("artifact-actions", trigger, theme)
            .disabled(self.save.loading() || self.browser.loading() || self.editor.is_some())
            .item(menu_item(tt("Rename")).icon("edit").on_click(
                cx.listener(|this, _, window, cx| this.start_edit(Edit::Rename, window, cx)),
            ))
            .separator()
            .items(
                [
                    (ArtifactVisibility::Private, tt("Private"), tt("Only you")),
                    (
                        ArtifactVisibility::Shared,
                        tt("Organisation"),
                        tt("Everyone on this server, signed in"),
                    ),
                    (
                        ArtifactVisibility::Public,
                        tt("Public"),
                        tt("Anyone the link reaches"),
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
                        .confirm(tt("Confirm access change"))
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
                menu_item(tt("Indexed"))
                    .selected(item.indexable)
                    .description(tt("Let search engines index the public page"))
                    .confirm(tt("Confirm access change"))
                    .on_click(cx.listener(move |this, _, _, cx| this.update(request.clone(), cx))),
            );
        }
        actions.separator().item(
            menu_item(tt("Delete")).icon("trash").danger().on_click(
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
        if self.save.loading() {
            return;
        }
        let field = cx.new(|cx| {
            let mut field = TextInput::single_line(tt("Title"), window, cx);
            if mode == Edit::Rename {
                field.set_value(item.title.clone(), window, cx);
            }
            field
        });
        field.read(cx).focus_handle(cx).focus(window);
        let change = cx.subscribe(&field, |_, _, _: &Changed, cx| cx.notify());
        self.editor = Some(Editor {
            mode,
            field,
            _change: change,
        });
        self.save.clear();
        cx.notify();
    }

    pub(super) fn editor(&self, item: &Artifact, theme: Theme, cx: &mut Context<Self>) -> Div {
        let Some(editor) = self.editor.as_ref() else {
            return column();
        };
        let delete = editor.mode == Edit::Delete;
        let enabled =
            !self.save.loading() && can_submit(item, editor.mode, editor.field.read(cx).value());
        let label = if delete {
            tt("Type the title to delete this artifact and all its versions.")
        } else {
            tt("Title")
        };
        let action = if delete {
            tt("Delete for good")
        } else {
            tt("Save")
        };
        column()
            .gap(px(6.))
            .p(px(12.))
            .flex_none()
            .child(pane::field(label, editor.field.clone(), theme))
            .when(delete, |view| {
                view.child(item.title.clone()).text_color(theme.bad)
            })
            .child(
                row()
                    .gap(px(8.))
                    .child(
                        button("cancel", tt("Cancel"), theme)
                            .disabled(self.save.loading())
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.editor = None;
                                this.save.clear();
                                cx.notify();
                            })),
                    )
                    .child(
                        button("save", action, theme)
                            .disabled(!enabled)
                            .color(if delete { theme.bad } else { theme.strong })
                            .on_click(cx.listener(|this, _, _, cx| this.submit(cx))),
                    ),
            )
    }

    fn submit(&mut self, cx: &mut Context<Self>) {
        let (Some(item), Some(editor)) = (self.owner(), self.editor.as_ref()) else {
            return;
        };
        let value = editor.field.read(cx).value();
        if self.save.loading() || !can_submit(item, editor.mode, value) {
            return;
        }
        let id = item.id.clone();
        if editor.mode == Edit::Rename {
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
        if self.save.loading() || self.owner().is_none_or(|item| item.id != request.id) {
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
