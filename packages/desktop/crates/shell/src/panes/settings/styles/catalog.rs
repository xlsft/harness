use harness_actions::Service;
use harness_locales::tt;
use harness_wire::harness::{
    common::v1::Scope,
    sync::v1::{
        Document, DocumentKind, DocumentRef, ListChangesRequest, PutDocumentRequest, change::Change,
    },
};
use serde_json::{Map, Value};
use std::collections::HashSet;

pub(super) fn builtins() -> [(&'static str, &'static str, &'static str); 5] {
    [
        ("default", tt("common.option.default"), "chat"),
        ("proactive", tt("settings.styles.proactive"), "ai"),
        ("concise", tt("settings.styles.concise"), "list"),
        ("explanatory", tt("settings.styles.explanatory"), "info"),
        ("learning", tt("settings.styles.learning"), "doc"),
    ]
}

pub(super) fn conflict() -> String {
    tt("settings.styles.conflict").to_owned()
}

#[derive(Default)]
pub(super) struct Catalog(Vec<Document>);

impl Catalog {
    pub(super) async fn read(service: Service) -> Result<Self, String> {
        let mut request = ListChangesRequest {
            kinds: vec![
                DocumentKind::Settings as i32,
                DocumentKind::OutputStyle as i32,
            ],
            ..Default::default()
        };
        let mut tokens = HashSet::new();
        let mut catalog = Self::default();
        loop {
            let page = service.list_changes(request.clone()).await?;
            if page.resync_required {
                return Err(conflict());
            }
            for change in page.changes.into_iter().filter_map(|item| item.change) {
                catalog.apply(change);
            }
            if page.next_page_token.is_empty() {
                if page.has_more {
                    return Err(conflict());
                }
                return Ok(catalog);
            }
            if !tokens.insert(page.next_page_token.clone()) {
                return Err(conflict());
            }
            request.page_token = page.next_page_token;
        }
    }

    pub(super) fn apply(&mut self, change: Change) {
        match change {
            Change::Document(document) => {
                if !matches!(document.scope(), Scope::Org | Scope::User)
                    || !(document.kind() == DocumentKind::OutputStyle
                        || document.kind() == DocumentKind::Settings && document.key == "user")
                {
                    return;
                }
                self.0.retain(|d| d.id != document.id);
                self.0.push(document);
            }
            Change::Tombstone(item) => self.0.retain(|d| d.id != item.id),
        }
    }

    pub(super) fn styles(&self, scope: Scope) -> impl Iterator<Item = &Document> {
        self.0.iter().filter(move |d| {
            d.kind() == DocumentKind::OutputStyle && (scope == Scope::User || d.scope() == scope)
        })
    }

    pub(super) fn unique(&self, name: &str) -> bool {
        let key = name.trim().to_lowercase();
        !key.is_empty()
            && name.trim().encode_utf16().count() <= 200
            && !builtins().iter().any(|(id, _, _)| *id == key)
            && !self
                .styles(Scope::User)
                .any(|d| d.key.to_lowercase() == key)
    }

    fn settings(&self, scope: Scope) -> Option<&Document> {
        self.0
            .iter()
            .find(|d| d.kind() == DocumentKind::Settings && d.scope() == scope)
    }

    fn preferences(&self, scope: Scope) -> Result<Map<String, Value>, String> {
        self.settings(scope).map_or_else(
            || Ok(Map::new()),
            |d| serde_json::from_str(&d.content).map_err(|_| conflict()),
        )
    }

    pub(super) fn selected(&self, scope: Scope) -> Result<String, String> {
        let settings = self.preferences(scope)?;
        Ok(settings
            .get("outputStyle")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_owned())
    }

    pub(super) fn in_use(&self, name: &str) -> bool {
        [Scope::User, Scope::Org].into_iter().any(|scope| {
            self.selected(scope)
                .map_or(true, |value| value.to_lowercase() == name.to_lowercase())
        })
    }

    pub(super) fn set_default(
        &self,
        scope: Scope,
        value: &str,
    ) -> Result<PutDocumentRequest, String> {
        let mut prefs = self.preferences(scope)?;
        if value.is_empty() {
            prefs.remove("outputStyle");
        } else {
            prefs.insert("outputStyle".into(), Value::String(value.into()));
        }
        Ok(request(
            self.settings(scope),
            scope,
            DocumentKind::Settings,
            "user",
            Value::Object(prefs).to_string(),
        ))
    }
}

pub(super) fn request(
    original: Option<&Document>,
    scope: Scope,
    kind: DocumentKind,
    key: &str,
    content: String,
) -> PutDocumentRequest {
    PutDocumentRequest {
        r#ref: Some(DocumentRef {
            scope: scope as i32,
            kind: kind as i32,
            key: key.into(),
            ..Default::default()
        }),
        content,
        base_version: Some(original.map_or(0, |d| d.version)),
        target_roles: original.map(|d| d.target_roles.clone()).unwrap_or_default(),
        source: "desktop".into(),
        ..Default::default()
    }
}
