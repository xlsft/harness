//! One command menu for the catalog and viewer, resolved against the active response.
use gpui::{ClipboardItem, Context, SharedString, prelude::*, px};
use harness_links::browser_address;
use harness_locales::{format_tt, tt};
use harness_ui::{Menu, Theme, icon, menu, menu_item, row, tooltip};
use harness_wire::harness::library::v1::{
    Artifact, ArtifactVisibility, OpenArtifactRequest, UpdateArtifactRequest,
};

use super::{Gallery, editor::Edit};

pub(super) fn share_link(item: &Artifact) -> Option<&str> {
    (item.mine && browser_address(&item.share_url)).then_some(&item.share_url)
}

fn access(
    item: &Artifact,
    visibility: ArtifactVisibility,
    indexable: bool,
) -> UpdateArtifactRequest {
    UpdateArtifactRequest {
        id: item.id.clone(),
        visibility: Some(visibility as i32),
        indexable: Some(visibility == ArtifactVisibility::Public && indexable),
        ..Default::default()
    }
}

impl Gallery {
    pub(super) fn actions(&self, item: &Artifact, cx: &mut Context<Self>) -> Menu {
        let theme = Theme::current();

        let hint = if self.selection.is_none() {
            format_tt("artifacts.editor.actionsFor", &[&item.title])
        } else {
            tt("artifacts.editor.actions").to_owned()
        };
        let target = item.id.clone();
        let trigger = row()
            .id(SharedString::from(format!("actions-trigger-{}", item.id)))
            .debug_selector(move || format!("artifact-actions-{target}"))
            .size(px(26.))
            .justify_center()
            .tooltip(tooltip(hint))
            .child(icon("more", 16., theme.text));
        let mut actions = menu(
            SharedString::from(format!("artifact-actions-{}", item.id)),
            trigger,
        )
        .width(288.)
        .disabled(self.busy() || self.editor.is_some());
        if self.selection.is_none() {
            let id = item.id.clone();
            actions = actions.item(
                menu_item(tt("artifacts.viewer.external"))
                    .icon("external")
                    .on_click(cx.listener(move |this, _, _, cx| this.open_browser(&id, cx))),
            );
        }
        if item.mine {
            let id = item.id.clone();
            actions = actions.item(
                menu_item(tt("common.action.rename"))
                    .debug_id("artifact-rename")
                    .icon("edit")
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.start_edit(&id, Edit::Rename, window, cx)
                    })),
            );
        }
        if self.selection.is_none() {
            if share_link(item).is_some() {
                let id = item.id.clone();
                actions = actions.item(
                    menu_item(tt("common.action.copyLink"))
                        .debug_id("artifact-copy-link")
                        .icon("link")
                        .on_click(cx.listener(move |this, _, _, cx| this.copy_link(&id, cx))),
                );
            }
            let id = item.id.clone();
            actions = actions.item(
                menu_item(tt("common.action.download"))
                    .icon("download")
                    .disabled(item.current.is_none())
                    .on_click(cx.listener(move |this, _, _, cx| this.download(&id, cx))),
            );
        }
        if !item.mine {
            return actions;
        }
        let current = item.visibility();
        let choices = [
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
        ];
        actions = actions
            .separator()
            .items(choices.map(|(visibility, label, hint)| {
                let id = item.id.clone();
                let entry = menu_item(label)
                    .description(hint)
                    .selected(visibility == current)
                    .disabled(visibility == current)
                    .confirm(tt("artifacts.access.confirm"))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.set_access(&id, visibility, None, cx)
                    }));
                if visibility == ArtifactVisibility::Private {
                    entry.section(tt("artifacts.access.audience"))
                } else {
                    entry
                }
            }));
        if current == ArtifactVisibility::Public {
            let id = item.id.clone();
            let indexable = !item.indexable;
            actions = actions.item(
                menu_item(tt("artifacts.access.indexable"))
                    .selected(item.indexable)
                    .description(tt("artifacts.access.indexableHint"))
                    .confirm(tt("artifacts.access.confirm"))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.set_access(&id, current, Some(indexable), cx)
                    })),
            );
        }
        let id = item.id.clone();
        actions.separator().item(
            menu_item(tt("common.action.delete"))
                .icon("trash")
                .danger()
                .on_click(cx.listener(move |this, _, window, cx| {
                    this.start_edit(&id, Edit::Delete, window, cx)
                })),
        )
    }

    fn set_access(
        &mut self,
        id: &str,
        visibility: ArtifactVisibility,
        indexable: Option<bool>,
        cx: &mut Context<Self>,
    ) {
        let Some(item) = self.owner(id) else {
            return;
        };
        if self.editor.is_some()
            || (indexable.is_some() && item.visibility() != ArtifactVisibility::Public)
        {
            return;
        }
        self.update(
            access(item, visibility, indexable.unwrap_or(item.indexable)),
            cx,
        );
    }

    fn copy_link(&mut self, id: &str, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        let Some(link) = self.owner(id).and_then(share_link) else {
            return;
        };
        cx.write_to_clipboard(ClipboardItem::new_string(link.to_owned()));
        self.clear_feedback();
        self.copied = true;
        cx.notify();
    }

    pub(super) fn open_browser(&mut self, id: &str, cx: &mut Context<Self>) {
        if self.busy()
            || self.artifact(id).is_none()
            || self
                .selection
                .as_ref()
                .is_some_and(|request| request.version != 0)
        {
            return;
        }
        self.clear_feedback();
        let request = OpenArtifactRequest { id: id.to_owned() };
        let service = self.ctx.service.clone();
        self.browser.load_then(
            cx,
            |this| &mut this.browser,
            async move {
                let response = service.open_artifact(request).await?;
                if !browser_address(&response.url) {
                    return Err(tt("artifacts.error.open").to_owned());
                }
                Ok(response.url)
            },
            |this, cx| {
                // Navigation URLs are single use. Only the owner's share_url is copyable.
                if let Some(url) = this.browser.take() {
                    cx.open_url(&url);
                }
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sharing_requires_an_owner_link_and_a_web_address() {
        let mut item = Artifact {
            share_url: "https://server.example/shared".to_owned(),
            ..Default::default()
        };
        assert!(share_link(&item).is_none());
        item.mine = true;
        assert_eq!(share_link(&item), Some(item.share_url.as_str()));
        for invalid in ["", "file:///tmp/x", "javascript:x", "https://evil@host"] {
            item.share_url = invalid.to_owned();
            assert!(share_link(&item).is_none());
        }
    }

    #[test]
    fn reducing_visibility_revokes_indexing_without_a_rename() {
        let item = Artifact {
            id: "owned".into(),
            ..Default::default()
        };
        for visibility in [
            ArtifactVisibility::Private,
            ArtifactVisibility::Shared,
            ArtifactVisibility::Public,
        ] {
            let change = access(&item, visibility, true);
            assert_eq!(change.id, item.id);
            assert_eq!(change.title, None);
            assert_eq!(change.visibility, Some(visibility as i32));
            assert_eq!(
                change.indexable,
                Some(visibility == ArtifactVisibility::Public)
            );
        }
        assert_eq!(
            access(&item, ArtifactVisibility::Public, false).indexable,
            Some(false)
        );
    }
}
