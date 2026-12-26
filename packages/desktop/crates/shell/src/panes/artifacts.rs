//! Global artifact gallery and the session-scoped published files list.

mod actions;
mod catalog;
mod download;
mod editor;
mod images;
mod presets;
mod viewer;

use gpui::{AnyView, App, Context, Div, Entity, Render, Subscription, Window, div, prelude::*, px};
use harness_input::{Placeholder, Submit, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, pane};
use harness_wire::harness::library::v1::{
    Artifact, ArtifactVersion, GetArtifactRequest, GetArtifactResponse, ListArtifactsRequest,
    ListArtifactsResponse, list_artifacts_request::Filter,
};

use harness_workspace::size::Precision;

use super::{PaneContext, resource::Resource};
pub(crate) use catalog::appearance as artifact_appearance;
use editor::Editor;

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Gallery>| {
        let global = ctx.session_id.is_empty();
        let search = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("artifacts.catalog.search")),
                window,
                cx,
            )
        });
        let submit = cx.subscribe(&search, |this, _, _: &Submit, cx| this.search(cx));
        cx.on_release_in(window, |this, window, cx| {
            this.thumbnails.clear(Some(window), cx)
        })
        .detach();
        let mut gallery = Gallery {
            request: ListArtifactsRequest {
                filter: if global { Filter::All } else { Filter::Mine } as i32,
                session_id: ctx.session_id.clone(),
                page_size: 200,
                ..Default::default()
            },
            ctx,
            grid: global,
            width: 320.,
            search,
            _submit: submit,
            catalog: Resource::default(),
            selection: None,
            details: Resource::default(),
            editor: None,
            copied: false,
            save: Resource::default(),
            browser: Resource::default(),
            download: Resource::default(),
            image: Resource::default(),
            thumbnails: images::Thumbnails::default(),
        };
        gallery.load(cx);
        if let Some(id) = gallery.ctx.section.take().filter(|id| !id.is_empty()) {
            gallery.select(Some(GetArtifactRequest { id, version: 0 }), cx);
        }
        gallery
    })
    .into()
}

fn file_label(version: Option<&ArtifactVersion>, include_name: bool) -> Option<String> {
    let file = version?.r#ref.as_ref()?;
    let size = Precision::Detailed.format(file.size.try_into().ok()?);
    if include_name && !file.name.is_empty() {
        return Some(format!("{} · {size}", file.name));
    }
    Some(size)
}

struct Gallery {
    ctx: PaneContext,
    request: ListArtifactsRequest,
    grid: bool,
    width: f32,
    search: Entity<TextInput>,
    _submit: Subscription,
    catalog: Resource<ListArtifactsResponse>,
    selection: Option<GetArtifactRequest>,
    details: Resource<GetArtifactResponse>,
    editor: Option<(String, Editor)>,
    copied: bool,
    save: Resource<()>,
    browser: Resource<String>,
    download: Resource<bool>,
    image: Resource<Vec<u8>>,
    thumbnails: images::Thumbnails,
}

impl Gallery {
    fn artifact(&self, id: &str) -> Option<&Artifact> {
        if let Some(request) = &self.selection {
            return self
                .details
                .data()?
                .artifact
                .as_ref()
                .filter(|item| request.id == id && item.id == id);
        }
        self.catalog
            .data()?
            .artifacts
            .iter()
            .find(|item| item.id == id)
    }

    fn owner(&self, id: &str) -> Option<&Artifact> {
        self.artifact(id).filter(|item| item.mine)
    }

    fn clear_feedback(&mut self) {
        self.copied = false;
        self.browser.clear();
        self.download.clear();
        self.save.clear();
    }

    fn feedback(&self, theme: Theme) -> Option<Div> {
        let (message, color) = if let Some(error) = self
            .save
            .error()
            .or_else(|| self.browser.error())
            .or_else(|| self.download.error())
        {
            (error.to_owned(), theme.bad)
        } else if self.copied {
            (tt("common.status.copied").to_owned(), theme.ok)
        } else if self.download.data() == Some(&true) {
            (tt("common.status.saved").to_owned(), theme.ok)
        } else {
            return None;
        };
        Some(div().px(px(12.)).text_color(color).child(message))
    }

    fn busy(&self) -> bool {
        self.save.loading() || self.browser.loading() || self.download.loading()
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        if self.busy() || self.editor.is_some() {
            return;
        }
        self.clear_feedback();
        let service = self.ctx.service.clone();
        let request = self.request.clone();
        self.thumbnails.clear(None, cx);
        self.catalog.load_then(
            cx,
            |this| &mut this.catalog,
            async move { service.list_artifacts(request).await },
            Self::load_thumbnails,
        );
    }

    fn search(&mut self, cx: &mut Context<Self>) {
        self.request.query = self.search.read(cx).value().trim().to_owned();
        self.request.page_token.clear();
        self.load(cx);
    }

    fn select(&mut self, selection: Option<GetArtifactRequest>, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        self.selection = selection;
        self.editor = None;
        self.clear_feedback();
        self.details.clear();
        self.image.clear();
        cx.notify();
        let Some(request) = self.selection.clone() else {
            return;
        };
        let service = self.ctx.service.clone();
        self.details.load_then(
            cx,
            |this| &mut this.details,
            async move {
                let result = service.get_artifact(request.clone()).await?;
                if result
                    .artifact
                    .as_ref()
                    .is_none_or(|item| item.id != request.id)
                {
                    return Err(tt("artifacts.error.open").to_owned());
                }
                Ok(result)
            },
            Self::load_image,
        );
    }
}

impl Render for Gallery {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        if let Some((id, editor)) = &self.editor
            && let Some(item) = self.owner(id)
        {
            return pane::frame(theme).child(
                pane::body("artifact-editor", theme)
                    .child(self.editor(item, editor, theme, cx))
                    .children(self.feedback(theme))
                    .when(self.busy(), |body| body.child(pane::loading(theme))),
            );
        }
        match self.selection.as_ref() {
            Some(request) => self.viewer(request, theme, window, cx),
            None => self.gallery(theme, cx),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::common::v1::ObjectRef;

    #[test]
    fn file_labels_preserve_missing_metadata_and_show_fractional_sizes() {
        let mut version = ArtifactVersion::default();
        assert_eq!(file_label(Some(&version), true), None);
        version.r#ref = Some(ObjectRef {
            name: "img.jpg".into(),
            size: 1536,
            ..Default::default()
        });
        assert_eq!(
            file_label(Some(&version), true).as_deref(),
            Some("img.jpg · 1.5 KB")
        );
        assert_eq!(file_label(Some(&version), false).as_deref(), Some("1.5 KB"));
    }
}
