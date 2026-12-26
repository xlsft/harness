//! Server documents and live tracker articles reached through the active client.
mod browser;
mod draft;
mod editor;
mod form;
mod import;
#[cfg(test)]
mod tests;

use super::{PaneContext, resource::Resource};
use gpui::{AnyView, App, Context, Entity, Subscription, Timer, Window, prelude::*};
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::tt;
use harness_wire::harness::{
    agent::v1::{
        BrowseKnowledgeRequest, BrowseKnowledgeResponse, ListAllKnowledgeSourcesRequest,
        ListAllKnowledgeSourcesResponse, ReadKnowledgeRequest, ReadKnowledgeResponse,
        SearchAllKnowledgeRequest, SearchAllKnowledgeResponse,
    },
    library::v1::{KnowledgeDocument, KnowledgeSource, KnowledgeSourceRef},
};
use std::time::Duration;

const SEARCH_DELAY: Duration = Duration::from_millis(250);
const SEARCH_LIMIT: i32 = 12;

#[derive(Default)]
struct Location {
    source: String,
    path: Vec<KnowledgeDocument>,
    revision: u64,
}

impl Location {
    fn select(&mut self, id: String) {
        self.source = id;
        self.path.clear();
        self.revision = self.revision.wrapping_add(1);
    }

    fn reconcile(&mut self, sources: &[KnowledgeSource], before: u64) -> bool {
        let mut refs = sources
            .iter()
            .filter_map(|s| s.r#ref.as_ref())
            .filter(|r| !r.id.is_empty());
        if refs.clone().any(|r| r.id == self.source) {
            return self.revision == before;
        }
        self.select(refs.next().map(|r| r.id.clone()).unwrap_or_default());
        true
    }

    fn request(&self) -> Option<BrowseKnowledgeRequest> {
        if self.source.is_empty() {
            return None;
        }
        // Only the first two components identify the provider. Its article key may contain colons.
        let parent_id = self
            .path
            .last()
            .and_then(|doc| doc.id.splitn(3, ':').nth(2))
            .unwrap_or_default()
            .to_owned();
        Some(BrowseKnowledgeRequest {
            source_id: self.source.clone(),
            parent_id,
            ..Default::default()
        })
    }
}

struct Knowledge {
    ctx: PaneContext,
    location: Location,
    sources: Resource<ListAllKnowledgeSourcesResponse>,
    directory: Resource<BrowseKnowledgeResponse>,
    query: Entity<TextInput>,
    _changed: Subscription,
    results: Resource<SearchAllKnowledgeResponse>,
    document: Resource<ReadKnowledgeResponse>,
    editor: editor::Editor,
}

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Knowledge>| {
        let query = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("knowledge.search")),
                window,
                cx,
            )
            .regular()
            .leading_icon("search")
        });
        let changed = cx.subscribe(&query, |this, _, _: &Changed, cx| this.search(cx));
        let mut view = Knowledge {
            ctx,
            location: Location::default(),
            sources: Resource::default(),
            directory: Resource::default(),
            query,
            _changed: changed,
            results: Resource::default(),
            document: Resource::default(),
            editor: editor::Editor::default(),
        };
        view.refresh(cx);
        view
    })
    .into()
}

impl Knowledge {
    fn available(&self) -> &[KnowledgeSource] {
        self.sources
            .data()
            .map_or(&[], |data| data.sources.as_slice())
    }

    fn source(&self) -> Option<&KnowledgeSourceRef> {
        self.available()
            .iter()
            .filter_map(|source| source.r#ref.as_ref())
            .find(|r| r.id == self.location.source)
    }

    fn refresh(&mut self, cx: &mut Context<Self>) {
        self.search(cx);
        let before = self.location.revision;
        let service = self.ctx.service.clone();
        self.sources.refresh_then(
            cx,
            |this| &mut this.sources,
            async move {
                service
                    .list_all_knowledge_sources(ListAllKnowledgeSourcesRequest {})
                    .await
            },
            move |this, cx| {
                if let Some(data) = this.sources.data()
                    && this.location.reconcile(&data.sources, before)
                {
                    this.browse(cx);
                }
            },
        );
    }

    fn browse(&mut self, cx: &mut Context<Self>) {
        self.location.revision = self.location.revision.wrapping_add(1);
        let Some(request) = self.location.request() else {
            self.directory.clear();
            cx.notify();
            return;
        };
        let service = self.ctx.service.clone();
        self.directory
            .load(cx, |this| &mut this.directory, async move {
                service.browse_knowledge(request).await
            });
    }

    fn search(&mut self, cx: &mut Context<Self>) {
        let field = self.query.read(cx);
        if field.composing() || field.value().trim().is_empty() {
            self.results.clear();
            cx.notify();
            return;
        }
        let request = SearchAllKnowledgeRequest {
            query: field.value().to_owned(),
            limit: SEARCH_LIMIT,
            ..Default::default()
        };
        let service = self.ctx.service.clone();
        self.results.load(cx, |this| &mut this.results, async move {
            Timer::after(SEARCH_DELAY).await;
            service.search_all_knowledge(request).await
        });
    }

    fn open_document(&mut self, id: String, window: &mut Window, cx: &mut Context<Self>) {
        let handle = window.window_handle();
        self.editor.file.clear();
        let service = self.ctx.service.clone();
        self.document.load_then(
            cx,
            |this| &mut this.document,
            async move {
                let response = service
                    .read_knowledge(ReadKnowledgeRequest {
                        document_id: id.clone(),
                    })
                    .await?;
                if response.document.as_ref().is_none_or(|d| d.id != id) {
                    return Err(tt("knowledge.failure").to_owned());
                }
                Ok(response)
            },
            move |this, cx| this.edit_loaded(handle, cx),
        );
    }
}
