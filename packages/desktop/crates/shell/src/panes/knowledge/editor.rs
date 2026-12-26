use super::{
    Knowledge, Resource,
    draft::{self, Draft, Key, Write},
    import::Imported,
};
use gpui::{App, Context, EntityId, Subscription, Window};
use harness_input::Changed;
use harness_wire::harness::{agent::v1::ReadKnowledgeResponse, common::v1::Scope};
use std::collections::HashMap;

#[derive(Default)]
pub(super) struct Editor {
    pub active: Option<Draft>,
    pub file: Resource<Option<Imported>>,
    retained: HashMap<Key, Draft>,
    watch: Vec<Subscription>,
    write: Resource<()>,
    writer: Option<EntityId>,
}

impl Editor {
    pub(super) fn busy(&self) -> bool {
        self.write.loading()
    }
    pub(super) fn saving_current(&self) -> bool {
        self.busy() && self.active.as_ref().map(|d| d.title.entity_id()) == self.writer
    }
    pub(super) fn error(&self) -> Option<&str> {
        self.file.error().or_else(|| {
            self.write
                .error()
                .filter(|_| self.active.as_ref().map(|d| d.title.entity_id()) == self.writer)
        })
    }
    fn retain(&mut self, cx: &App) {
        if let Some(mut draft) = self.active.take()
            && draft.dirty(cx)
        {
            draft.confirming = false;
            self.retained.insert(draft.key(), draft);
        }
        self.file.clear();
        self.watch.clear();
    }
    fn restore(
        &mut self,
        origin: Option<ReadKnowledgeResponse>,
        scope: Scope,
        window: &mut Window,
        cx: &mut App,
    ) {
        let key = origin
            .as_ref()
            .and_then(|data| data.document.as_ref())
            .map_or(Key::New(scope), |doc| Key::Existing(doc.id.clone()));
        let draft = if let Some(mut saved) = self.retained.remove(&key) {
            // The last server read owns permissions even when the user has a draft.
            saved.original = origin;
            saved
        } else {
            Draft::new(scope, origin, window, cx)
        };
        self.active = Some(draft);
    }
    fn watch(&mut self, cx: &mut Context<Knowledge>) {
        self.watch.clear();
        if let Some(draft) = &self.active {
            for field in [&draft.title, &draft.body] {
                self.watch
                    .push(cx.subscribe(field, |this, _, _: &Changed, cx| {
                        if let Some(active) = &mut this.editor.active {
                            active.confirming = false;
                        }
                        cx.notify();
                    }));
            }
        }
    }
}

impl Knowledge {
    pub(super) fn close_editor(&mut self, cx: &mut Context<Self>) {
        self.document.clear();
        self.editor.active = None;
        self.editor.watch.clear();
        self.editor.file.clear();
        cx.notify();
    }

    pub(super) fn create(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(scope) = draft::default_scope(self.available(), &self.location.source) else {
            return;
        };
        self.editor.retain(cx);
        self.close_editor(cx);
        self.editor.restore(None, scope, window, cx);
        self.editor.watch(cx);
    }

    pub(super) fn edit_loaded(&mut self, handle: gpui::AnyWindowHandle, cx: &mut Context<Self>) {
        let Some(doc) = self.document.data().and_then(|data| data.document.as_ref()) else {
            return;
        };
        self.editor.retain(cx);
        if !draft::editable(doc) {
            self.editor.retained.remove(&Key::Existing(doc.id.clone()));
            return;
        }
        let scope = doc.scope();
        let data = self.document.take();
        let _ = handle.update(cx, |_, window, app| {
            self.editor.restore(data, scope, window, app)
        });
        self.editor.watch(cx);
    }

    pub(super) fn commit(&mut self, remove: bool, cx: &mut Context<Self>) {
        if self.editor.busy() || self.editor.file.loading() || self.document.loading() {
            return;
        }
        let writable = draft::scopes(self.available());
        let Some(active) = &mut self.editor.active else {
            return;
        };
        if remove && !active.confirming && active.document().is_some_and(draft::editable) {
            active.confirming = true;
            cx.notify();
            return;
        }
        let Some(write) = active.request(remove, &writable, cx) else {
            return;
        };
        let owner = active.title.entity_id();
        let key = active.key();
        self.editor.writer = Some(owner);
        let service = self.ctx.service.clone();
        self.editor.write.load_then(
            cx,
            |this| &mut this.editor.write,
            async move {
                match write {
                    Write::Create(request) => {
                        service.create_knowledge_document(request).await.map(drop)
                    }
                    Write::Update(request) => {
                        service.update_knowledge_document(request).await.map(drop)
                    }
                    Write::Delete(request) => {
                        service.delete_knowledge_document(request).await.map(drop)
                    }
                }
            },
            move |this, cx| {
                if this
                    .editor
                    .active
                    .as_ref()
                    .is_some_and(|draft| draft.title.entity_id() == owner)
                {
                    this.close_editor(cx);
                }
                if this
                    .editor
                    .retained
                    .get(&key)
                    .is_some_and(|draft| draft.title.entity_id() == owner)
                {
                    this.editor.retained.remove(&key);
                }
                this.refresh(cx);
            },
        );
    }
}
