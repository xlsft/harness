//! User and server output presets backed by versioned sync documents.
mod catalog;
mod editor;
#[cfg(test)]
mod tests;

use super::{PaneContext, Resource};
use catalog::{Catalog, builtins, conflict};
use editor::Editor;
use gpui::{AnyView, App, Context, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, button, column, icon, icon_button, list_action, menu_item, pane, row};
use harness_wire::harness::{
    auth::v1::GetMyAccessResponse,
    common::v1::Scope,
    sync::v1::{PutDocumentRequest, change::Change, put_document_response},
};

struct Styles {
    ctx: PaneContext,
    read: Resource<Catalog>,
    catalog: Catalog,
    access: Resource<GetMyAccessResponse>,
    save: Resource<Change>,
    scope: Scope,
    editor: Option<Editor>,
    saved: bool,
}

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| Styles::new(ctx, cx)).into()
}

impl Styles {
    fn new(ctx: PaneContext, cx: &mut Context<Self>) -> Self {
        let mut styles = Styles {
            ctx,
            read: Resource::default(),
            catalog: Catalog::default(),
            access: Resource::default(),
            save: Resource::default(),
            scope: Scope::User,
            editor: None,
            saved: false,
        };
        styles.load(cx);
        styles
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        if self.save.loading() || self.read.loading() {
            return;
        }
        self.saved = false;
        self.scope = Scope::User;
        self.editor = None;
        self.save.clear();
        let service = self.ctx.service.clone();
        self.access.load(cx, |this| &mut this.access, async move {
            service.get_my_access(Default::default()).await
        });
        self.read.load_then(
            cx,
            |this| &mut this.read,
            Catalog::read(self.ctx.service.clone()),
            |this, _| {
                if let Some(catalog) = this.read.take() {
                    this.catalog = catalog;
                }
            },
        );
    }

    fn admin(&self) -> bool {
        self.access.data().is_some_and(|access| {
            access
                .capabilities
                .iter()
                .any(|key| key == "policy.documents")
        })
    }

    fn editable(&self, scope: Scope) -> bool {
        scope == Scope::User || (scope == Scope::Org && self.admin())
    }

    fn commit(
        &mut self,
        change: impl Future<Output = Result<Change, String>> + 'static,
        cx: &mut Context<Self>,
    ) {
        if self.save.loading() || self.read.loading() {
            return;
        }
        self.saved = false;
        self.save.load_then(
            cx,
            |this| &mut this.save,
            change,
            |this, _| {
                if let Some(change) = this.save.take() {
                    this.catalog.apply(change);
                    this.editor = None;
                    this.saved = true;
                }
            },
        );
    }

    fn put(&mut self, request: PutDocumentRequest, cx: &mut Context<Self>) {
        if !request
            .r#ref
            .as_ref()
            .is_some_and(|reference| self.editable(reference.scope()))
        {
            return;
        }
        let service = self.ctx.service.clone();
        self.commit(
            async move {
                match service.put_document(request).await?.result {
                    Some(put_document_response::Result::Document(doc)) => Ok(Change::Document(doc)),
                    _ => Err(conflict()),
                }
            },
            cx,
        );
    }

    fn defaults(&self, theme: Theme, cx: &Context<Self>) -> gpui::Div {
        let scope = self.scope;
        let Ok(selected) = self.catalog.selected(scope) else {
            return pane::error(conflict(), theme);
        };
        let mut options = vec![];
        if scope == Scope::User {
            options.push((String::new(), tt("settings.styles.inherit").to_owned()));
        }
        options.extend(
            builtins()
                .into_iter()
                .map(|(id, label, _)| (id.to_owned(), label.to_owned())),
        );
        options.extend(
            self.catalog
                .styles(scope)
                .map(|d| (d.key.clone(), d.key.clone())),
        );
        let index = options
            .iter()
            .position(|(key, _)| key == &selected)
            .unwrap_or_default();
        let menu = pane::select_menu("style-default", options[index].1.clone(), theme)
            .disabled(self.save.loading())
            .items(options.into_iter().enumerate().map(|(i, (key, label))| {
                menu_item(label).selected(index == i).on_click(cx.listener(
                    move |this, _, _, cx| {
                        if index != i
                            && this.scope == scope
                            && this.editor.is_none()
                            && let Ok(request) = this.catalog.set_default(scope, &key)
                        {
                            this.put(request, cx);
                        }
                    },
                ))
            }));
        column()
            .gap(px(6.))
            .flex_none()
            .child(pane::section(tt("speech.defaults.title"), theme))
            .child(
                div()
                    .text_color(theme.muted)
                    .child(if scope == Scope::User {
                        tt("settings.styles.personalHint")
                    } else {
                        tt("settings.styles.serverHint")
                    }),
            )
            .child(pane::setting(tt("settings.styles.label"), menu, theme))
    }
}

impl Render for Styles {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let mut body = pane::body("styles", theme).gap(px(8.));
        if self.read.loading() {
            return body.child(pane::loading(theme));
        }
        if let Some(error) = self.read.error() {
            return body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        if self.admin() {
            body = body.child(
                pane::toolbar(theme).children(
                    [
                        (Scope::User, "styles-user", tt("slash.source.personal")),
                        (Scope::Org, "styles-server", tt("common.label.server")),
                    ]
                    .into_iter()
                    .map(|(scope, id, label)| {
                        pane::tab(id, label, self.scope == scope, theme).on_click(cx.listener(
                            move |this, _, _, cx| {
                                if !this.save.loading() && this.editor.is_none() {
                                    this.scope = scope;
                                    this.saved = false;
                                    this.save.clear();
                                    cx.notify();
                                }
                            },
                        ))
                    }),
                ),
            );
        }
        let busy = self.save.loading();
        if self.editor.is_none() {
            if let Some(error) = self.save.error() {
                body = body.child(pane::retry(
                    error.to_owned(),
                    theme,
                    cx.listener(|this, _, _, cx| this.load(cx)),
                ));
            } else if self.saved {
                body = body.child(div().text_color(theme.ok).child(tt("common.status.saved")));
            }
        }
        body = body.child(self.defaults(theme, cx)).child(
            pane::section(tt("settings.styles.title"), theme)
                .child(div().flex_1())
                .child(
                    icon_button(
                        "styles-refresh",
                        "refresh",
                        tt("common.action.refresh"),
                        theme,
                    )
                    .disabled(busy)
                    .on_click(cx.listener(|this, _, _, cx| this.load(cx))),
                )
                .child(
                    button("style-add", tt("settings.styles.add"), theme)
                        .disabled(busy)
                        .on_click(cx.listener(|this, _, window, cx| this.edit(None, window, cx))),
                ),
        );
        for (_, label, glyph) in builtins() {
            body = body.child(
                row()
                    .flex_none()
                    .gap(px(10.))
                    .p(px(10.))
                    .child(icon(glyph, 16., theme.muted))
                    .child(pane::caption(label, "", theme))
                    .child(
                        div()
                            .text_color(theme.muted)
                            .child(tt("slash.source.builtin")),
                    ),
            );
        }
        for (index, document) in self.catalog.styles(self.scope).enumerate() {
            let id = document.id.clone();
            let label = if document.scope() == Scope::Org {
                tt("providers.scope.global")
            } else {
                tt("common.filter.owned")
            };
            body = body.child(
                list_action(pane::item(("style", index), theme), theme)
                    .h(px(44.))
                    .gap(px(10.))
                    .child(icon("doc", 16., theme.muted))
                    .child(pane::caption(document.key.clone(), "", theme))
                    .child(div().text_color(theme.muted).child(label))
                    .child(icon("right", 14., theme.muted))
                    .on_click(
                        cx.listener(move |this, _, window, cx| this.edit(Some(&id), window, cx)),
                    ),
            );
        }
        body.when_some(self.editor.as_ref(), |body, editor| {
            body.child(self.dialog(editor, theme, cx))
        })
    }
}
