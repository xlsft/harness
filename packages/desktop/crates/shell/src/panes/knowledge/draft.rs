//! Pending document changes belong to one form and never change server-owned messages.
use gpui::{App, Entity, Window, prelude::*};
use harness_input::{Placeholder, TextInput};
use harness_locales::tt;
use harness_wire::harness::{
    agent::v1::ReadKnowledgeResponse,
    common::v1::Scope,
    library::v1::{
        CreateKnowledgeDocumentRequest, DeleteKnowledgeDocumentRequest, KnowledgeDocument,
        KnowledgeSource, KnowledgeSourceKind, UpdateKnowledgeDocumentRequest,
    },
};

pub(super) const MAX_CONTENT_BYTES: usize = 900 * 1024;

#[derive(Clone, Hash, PartialEq, Eq)]
pub(super) enum Key {
    New(Scope),
    Existing(String),
}

pub(super) struct Draft {
    pub original: Option<ReadKnowledgeResponse>,
    pub title: Entity<TextInput>,
    pub body: Entity<TextInput>,
    pub scope: Scope,
    pub filename: String,
    pub confirming: bool,
}

pub(super) enum Write {
    Create(CreateKnowledgeDocumentRequest),
    Update(UpdateKnowledgeDocumentRequest),
    Delete(DeleteKnowledgeDocumentRequest),
}

fn writable(source: &KnowledgeSource) -> Option<Scope> {
    let info = source.r#ref.as_ref()?;
    (source.writable
        && info.kind() == KnowledgeSourceKind::Internal
        && matches!(info.scope(), Scope::User | Scope::Org))
    .then(|| info.scope())
}

pub(super) fn default_scope(sources: &[KnowledgeSource], selected: &str) -> Option<Scope> {
    sources
        .iter()
        .find(|source| source.r#ref.as_ref().is_some_and(|r| r.id == selected))
        .and_then(writable)
        .or_else(|| {
            sources
                .iter()
                .filter_map(writable)
                .find(|scope| *scope == Scope::User)
        })
}

pub(super) fn scopes(sources: &[KnowledgeSource]) -> Vec<Scope> {
    let mut available = Vec::new();
    for scope in sources.iter().filter_map(writable) {
        if !available.contains(&scope) {
            available.push(scope);
        }
    }
    available
}

pub(super) fn editable(document: &KnowledgeDocument) -> bool {
    document.editable
        && !document.id.is_empty()
        && !document.id.starts_with("conn:")
        && document
            .source
            .as_ref()
            .is_none_or(|s| s.kind() != KnowledgeSourceKind::Provider)
}

impl Draft {
    pub(super) fn new(
        scope: Scope,
        origin: Option<ReadKnowledgeResponse>,
        window: &mut Window,
        cx: &mut App,
    ) -> Self {
        let doc = origin.as_ref().and_then(|data| data.document.as_ref());
        let title = cx.new(|cx| {
            let mut input = TextInput::single_line(
                Placeholder::Localized(|| tt("artifacts.editor.title")),
                window,
                cx,
            )
            .regular();
            if let Some(doc) = doc {
                input.set_value(doc.title.clone(), window, cx);
            }
            input
        });
        let body = cx.new(|cx| {
            let mut input = TextInput::new(
                Placeholder::Localized(|| tt("knowledge.content")),
                window,
                cx,
            );
            if let Some(data) = &origin {
                input.set_value(data.content.clone(), window, cx);
            }
            input
        });
        Self {
            scope,
            title,
            body,
            filename: String::new(),
            confirming: false,
            original: origin,
        }
    }

    pub(super) fn document(&self) -> Option<&KnowledgeDocument> {
        self.original.as_ref()?.document.as_ref()
    }

    pub(super) fn key(&self) -> Key {
        self.document()
            .map_or(Key::New(self.scope), |doc| Key::Existing(doc.id.clone()))
    }

    pub(super) fn dirty(&self, cx: &App) -> bool {
        self.body.read(cx).value() != self.original.as_ref().map_or("", |v| &v.content)
            || self.title.read(cx).value() != self.document().map_or("", |doc| &doc.title)
            || !self.filename.is_empty()
    }

    pub(super) fn request(&self, remove: bool, writable: &[Scope], cx: &App) -> Option<Write> {
        if remove {
            let doc = self.document().filter(|d| editable(d) && self.confirming)?;
            return Some(Write::Delete(DeleteKnowledgeDocumentRequest {
                id: doc.id.clone(),
            }));
        }
        let title = self.title.read(cx);
        let body = self.body.read(cx);
        if title.composing() || body.composing() || body.value().len() > MAX_CONTENT_BYTES {
            return None;
        }
        let title = title.value().to_owned();
        let content = body.value().to_owned();
        if let Some(data) = &self.original {
            let doc = data.document.as_ref().filter(|d| editable(d))?;
            return Some(Write::Update(UpdateKnowledgeDocumentRequest {
                id: doc.id.clone(),
                title: Some(title),
                content: Some(content),
            }));
        }
        writable.contains(&self.scope).then(|| {
            Write::Create(CreateKnowledgeDocumentRequest {
                scope: self.scope as i32,
                title,
                content,
                source_name: self.filename.clone(),
            })
        })
    }
}
