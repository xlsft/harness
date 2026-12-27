use super::{super::time::time_ago, Knowledge};
use gpui::{Context, Div, Render, Window, div, prelude::*, px};
use harness_links::browser_address;
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, icon, icon_button, list_action, pane, row};
use harness_wire::harness::{
    common::v1::Scope,
    library::v1::{KnowledgeSourceKind, KnowledgeSourceRef},
};
use harness_workspace::size::Precision;

fn source_name(source: Option<&KnowledgeSourceRef>) -> &str {
    source.map_or("", |s| &s.name)
}

impl Knowledge {
    fn sources_view(&self, cx: &Context<Self>) -> Div {
        let theme = Theme::current();
        let mut view = column()
            .w(px(220.))
            .max_w_full()
            .gap(px(2.))
            .child(pane::section(tt("knowledge.sources")));
        for (i, source) in self.available().iter().enumerate() {
            let Some(info) = &source.r#ref else {
                continue;
            };
            let id = info.id.clone();
            let scope = if info.scope() == Scope::Org {
                tt("knowledge.scope.global")
            } else {
                tt("common.filter.owned")
            };
            let origin = if info.provider.is_empty() {
                source.document_count.to_string()
            } else {
                info.provider.clone()
            };
            view = view.child(
                list_action(pane::item(("knowledge-source", i)))
                    .h(px(44.))
                    .when(self.location.source == id, |v| v.bg(theme.raised))
                    .child(pane::caption(
                        info.name.clone(),
                        format!("{scope} · {origin}"),
                    ))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.close_editor(cx);
                        this.location.select(id.clone());
                        this.browse(cx);
                    })),
            );
        }
        view
    }

    fn directory_view(&self, cx: &Context<Self>) -> Div {
        let theme = Theme::current();
        let mut view = column().min_w(px(180.)).flex_1().gap(px(4.));
        if !self.location.path.is_empty() {
            let mut path = row().gap(px(6.)).flex_wrap();
            for (depth, title) in std::iter::once(source_name(self.source()))
                .chain(self.location.path.iter().map(|doc| doc.title.as_str()))
                .enumerate()
            {
                path = path.when(depth > 0, |v| v.child("/")).child(
                    button(("knowledge-back", depth), title.to_owned())
                        .color(theme.accent)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.location.path.truncate(depth);
                            this.browse(cx);
                        })),
                );
            }
            view = view.child(path);
        }
        if self.directory.loading() || (self.sources.loading() && self.sources.data().is_none()) {
            return view.child(pane::loading());
        }
        if let Some(message) = self.directory.error() {
            return view.child(pane::retry(
                message.to_owned(),
                cx.listener(|this, _, _, cx| this.browse(cx)),
            ));
        }
        let Some(page) = self
            .directory
            .data()
            .filter(|page| !page.documents.is_empty())
        else {
            return view.child(pane::empty("page", tt("knowledge.noDocuments"), ""));
        };
        let internal = self
            .source()
            .is_some_and(|source| source.kind() == KnowledgeSourceKind::Internal);
        for (i, doc) in page.documents.iter().enumerate() {
            let id = doc.id.clone();
            let updated = time_ago(&doc.updated_at);
            let details = if internal {
                let size = Precision::Detailed.format(doc.size.try_into().unwrap_or_default());
                [size, updated]
                    .into_iter()
                    .filter(|v| !v.is_empty())
                    .collect::<Vec<_>>()
                    .join(" · ")
            } else {
                updated
            };
            let open = list_action(pane::item(("knowledge-document", i)))
                .h(px(44.))
                .flex_1()
                .min_w_0()
                .child(icon("page", 14., theme.muted))
                .child(pane::caption(doc.title.clone(), details))
                .on_click(cx.listener(move |this, _, window, cx| {
                    this.open_document(id.clone(), window, cx)
                }));
            view = view.child(row().flex_none().min_w_0().child(open).when(
                doc.has_children,
                |v| {
                    let parent = doc.clone();
                    v.child(
                        button(("knowledge-inside", i), tt("knowledge.inside")).on_click(
                            cx.listener(move |this, _, _, cx| {
                                this.location.path.push(parent.clone());
                                this.browse(cx);
                            }),
                        ),
                    )
                },
            ));
        }
        view.when(page.has_more, |v| {
            v.child(div().text_color(theme.muted).child(tt("knowledge.more")))
        })
    }

    fn browse_view(&self, cx: &Context<Self>) -> Div {
        let theme = Theme::current();
        if self.results.loading() {
            return pane::loading();
        }
        if let Some(message) = self.results.error() {
            return pane::retry(
                message.to_owned(),
                cx.listener(|this, _, _, cx| this.search(cx)),
            );
        }
        let Some(results) = self.results.data() else {
            return div()
                .flex()
                .flex_wrap()
                .flex_none()
                .gap(px(20.))
                .child(self.sources_view(cx))
                .child(self.directory_view(cx));
        };
        let mut view = column().flex_none().gap(px(8.));
        for warning in &results.warnings {
            view = view.child(div().text_color(theme.warn).child(format_tt(
                "knowledge.warning",
                &[&source_name(warning.source.as_ref()), &warning.message],
            )));
        }
        if results.hits.is_empty() {
            return view.child(pane::empty("search", tt("common.filter.empty"), ""));
        }
        for (i, hit) in results.hits.iter().enumerate() {
            let id = hit.document_id.clone();
            view = view.child(
                list_action(column().id(("knowledge-hit", i)))
                    .flex_none()
                    .gap(px(4.))
                    .p(px(10.))
                    .border_1()
                    .border_color(theme.line)
                    .child(row().child(pane::caption(
                        hit.title.clone(),
                        source_name(hit.source.as_ref()).to_owned(),
                    )))
                    .child(
                        div()
                            .text_size(px(12.))
                            .max_h(px(72.))
                            .overflow_hidden()
                            .child(hit.snippet.clone()),
                    )
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.open_document(id.clone(), window, cx)
                    })),
            );
        }
        view
    }

    fn document_view(&self, cx: &Context<Self>) -> Div {
        let Some(data) = self.document.data() else {
            return div();
        };
        let Some(doc) = &data.document else {
            return div();
        };
        let mut view = column()
            .flex_none()
            .gap(px(8.))
            .child(pane::section(doc.title.clone()));
        if let Some(source) = &doc.source {
            view = view.child(format_tt("issues.board.source", &[&source.name]));
        }
        if browser_address(&doc.url) {
            let url = doc.url.clone();
            view = view.child(
                button("open-knowledge-tracker", tt("knowledge.openTracker"))
                    .on_click(move |_, _, cx| cx.open_url(&url)),
            );
        }
        view.child(data.content.clone()).child(
            button("close-knowledge", tt("attempts.close")).on_click(cx.listener(
                |this, _, _, cx| {
                    this.close_editor(cx);
                    cx.notify();
                },
            )),
        )
    }
}

impl Render for Knowledge {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();
        pane::frame()
            .child(
                pane::toolbar()
                    .child(div().flex_1())
                    .when(
                        super::draft::default_scope(self.available(), &self.location.source)
                            .is_some(),
                        |v| {
                            v.child(
                                button("knowledge-add", tt("knowledge.add"))
                                    .primary()
                                    .on_click(
                                        cx.listener(|this, _, window, cx| this.create(window, cx)),
                                    ),
                            )
                        },
                    )
                    .child(
                        icon_button("refresh-knowledge", "refresh", tt("common.action.refresh"))
                            .disabled(self.sources.loading())
                            .on_click(cx.listener(|this, _, _, cx| this.refresh(cx))),
                    ),
            )
            .child(
                pane::body("knowledge")
                    .gap(px(10.))
                    .child(
                        div()
                            .text_size(px(12.5))
                            .text_color(theme.muted)
                            .child(tt("knowledge.description")),
                    )
                    .when_some(
                        self.editor
                            .error()
                            .or_else(|| self.sources.error())
                            .or_else(|| self.document.error()),
                        |v, e| v.child(pane::error(e.to_owned())),
                    )
                    .when(self.document.loading(), |v| v.child(pane::loading()))
                    .when(self.document.data().is_some(), |v| {
                        v.child(self.document_view(cx))
                    })
                    .when_some(self.editor.active.as_ref(), |v, active| {
                        v.child(self.editor_view(active, cx))
                    })
                    .child(self.query.clone())
                    .child(self.browse_view(cx)),
            )
    }
}
