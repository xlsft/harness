//! Fetch stored screenshots one at a time. Rendering never executes published HTML.

use super::{Gallery, Resource, download::selected};
use gpui::{App, Context, RenderImage, Window};
use harness_locales::tt;
use harness_ui::{PREVIEW_BYTES, decode_preview};
use harness_wire::harness::{
    agent::v1::CreateArtifactTicketRequest,
    library::v1::{Artifact, ArtifactKind},
};
use std::{
    collections::{HashMap, VecDeque},
    sync::Arc,
};

#[derive(Default)]
pub(super) struct Thumbnails {
    pending: VecDeque<String>,
    read: Resource<Option<Arc<RenderImage>>>,
    ready: HashMap<String, Arc<RenderImage>>,
}

impl Thumbnails {
    pub(super) fn get(&self, id: &str) -> Option<Arc<RenderImage>> {
        self.ready.get(id).cloned()
    }

    pub(super) fn clear(&mut self, mut window: Option<&mut Window>, cx: &mut App) {
        self.read.clear();
        self.pending.clear();
        for (_, image) in self.ready.drain() {
            cx.drop_image(image, window.as_deref_mut());
        }
    }
}

fn has_thumbnail(item: &Artifact) -> bool {
    item.kind() == ArtifactKind::Page && item.current.is_some() && item.thumbnail.is_some()
}

impl Gallery {
    pub(super) fn load_thumbnails(&mut self, cx: &mut Context<Self>) {
        if let Some(data) = self.catalog.data() {
            self.thumbnails.pending.extend(
                data.artifacts
                    .iter()
                    .filter(|item| has_thumbnail(item))
                    .map(|item| item.id.clone()),
            );
        }
        self.next_thumbnail(cx);
    }

    fn next_thumbnail(&mut self, cx: &mut Context<Self>) {
        let Some(id) = self.thumbnails.pending.pop_front() else {
            return;
        };
        let request = CreateArtifactTicketRequest {
            artifact_id: id.clone(),
        };
        let service = self.ctx.service.clone();
        let executor = cx.background_executor().clone();
        self.thumbnails.read.load_then(
            cx,
            |this| &mut this.thumbnails.read,
            async move {
                // A missing screenshot falls back to the kind icon and must not block later rows.
                let Ok(bytes) = service.artifact_thumbnail(request).await else {
                    return Ok(None);
                };
                Ok(executor
                    .spawn(async move { decode_preview("image/jpeg", &bytes, 320, 160) })
                    .await)
            },
            move |this, cx| {
                if let Some(image) = this.thumbnails.read.take().flatten() {
                    this.thumbnails.ready.insert(id, image);
                }
                this.next_thumbnail(cx);
            },
        );
    }

    pub(super) fn load_image(&mut self, cx: &mut Context<Self>) {
        let (Some(details), Some(mut request)) = (self.details.data(), self.selection.clone())
        else {
            return;
        };
        if !details
            .artifact
            .as_ref()
            .is_some_and(|item| item.kind() == ArtifactKind::Image)
        {
            return;
        }
        let Some(version) = selected(details, request.version) else {
            return;
        };
        let Some(file) = version.r#ref.as_ref() else {
            return;
        };
        request.version = version.number;
        let size = file.size;
        let service = self.ctx.service.clone();
        self.image.load(cx, |this| &mut this.image, async move {
            if size > PREVIEW_BYTES as i64 {
                return Err(tt("preview.image.unavailable").to_owned());
            }
            service.artifact_content(request).await
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_published_pages_with_stored_previews_need_tickets() {
        let mut item = Artifact {
            kind: ArtifactKind::Page as i32,
            current: Some(Default::default()),
            ..Default::default()
        };
        assert!(!has_thumbnail(&item));
        item.thumbnail = Some(Default::default());
        assert!(has_thumbnail(&item));
        item.kind = ArtifactKind::File as i32;
        assert!(!has_thumbnail(&item));
    }
}
