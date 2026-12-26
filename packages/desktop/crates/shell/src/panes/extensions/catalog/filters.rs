use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, menu_item, pane, row};
use harness_wire::harness::agent::v1::{
    DiscoverExtensionsRequest, DiscoverExtensionsResponse, ExtensionKind,
};

use super::{Extensions, Tab};

impl Extensions {
    pub(in super::super) fn catalog_search(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let kind = self.catalog.request.kind();
        let kinds = [
            (ExtensionKind::Skill, Tab::Skills.label()),
            (ExtensionKind::Plugin, Tab::Plugins.label()),
            (ExtensionKind::Connector, Tab::Connectors.label()),
        ];
        let label = kinds
            .iter()
            .find(|(k, _)| *k == kind)
            .map_or("", |(_, s)| *s);
        pane::toolbar(theme)
            .child(
                pane::select_menu("catalog-kind", label, theme)
                    .disabled(self.save.loading())
                    .items(kinds.map(|(k, label)| {
                        menu_item(label).selected(kind == k).on_click(cx.listener(
                            move |this, _, _, cx| {
                                let request = &mut this.catalog.request;
                                *request = DiscoverExtensionsRequest {
                                    kind: k as i32,
                                    query: request.query.clone(),
                                    hide_installed: request.hide_installed,
                                    ..Default::default()
                                };
                                this.catalog.reset_pages();
                                this.fetch_catalog(false, false, cx);
                            },
                        ))
                    })),
            )
            .child(div().flex_1().min_w_0().child(self.catalog.search.clone()))
    }

    pub(super) fn filters(
        &self,
        data: &DiscoverExtensionsResponse,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let query = &self.catalog.request;
        let mut bar = row().flex_wrap().gap(px(6.)).flex_none();
        let mut filters = vec![(
            "catalog-sort",
            query.sort.as_str(),
            vec![
                ("", tt("extensions.catalog.default")),
                ("name", tt("common.field.name")),
                ("updated", tt("issues.sort.updated")),
            ],
        )];
        if !data.sources.is_empty() || !query.source.is_empty() {
            let mut items = vec![("", tt("extensions.catalog.source"))];
            items.extend(data.sources.iter().map(|s| (s.as_str(), s.as_str())));
            filters.push(("catalog-source", query.source.as_str(), items));
        }
        if !data.categories.is_empty() || !query.category.is_empty() {
            let mut items = vec![("", tt("extensions.catalog.category"))];
            items.extend(
                data.categories
                    .iter()
                    .map(|c| (c.name.as_str(), c.name.as_str())),
            );
            filters.push(("catalog-category", query.category.as_str(), items));
        }
        if query.kind() == ExtensionKind::Connector {
            filters.push((
                "catalog-type",
                query.connector_type.as_str(),
                vec![
                    ("", tt("extensions.catalog.connectorType")),
                    ("local", tt("extensions.catalog.local")),
                    ("remote", tt("session.history.remote")),
                ],
            ));
        }
        for (id, current, options) in filters {
            let label = options
                .iter()
                .find(|(v, _)| *v == current)
                .map_or(current, |(_, l)| *l)
                .to_owned();
            bar = bar.child(
                pane::select_menu(id, label, theme)
                    .disabled(self.save.loading())
                    .items(options.into_iter().map(|(value, label)| {
                        let value = value.to_owned();
                        menu_item(label.to_owned())
                            .selected(value == current)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                let request = &mut this.catalog.request;
                                let field = match id {
                                    "catalog-source" => &mut request.source,
                                    "catalog-type" => &mut request.connector_type,
                                    "catalog-category" => &mut request.category,
                                    _ => &mut request.sort,
                                };
                                field.clone_from(&value);
                                this.catalog.reset_pages();
                                this.fetch_catalog(false, false, cx);
                            }))
                    })),
            );
        }
        let label = tt("extensions.catalog.hideInstalled");
        bar.child(pane::setting(
            label,
            pane::switch("catalog-installed", label, query.hide_installed, theme)
                .disabled(self.save.loading())
                .on_click(cx.listener(|this, _, _, cx| {
                    this.catalog.request.hide_installed = !this.catalog.request.hide_installed;
                    this.catalog.reset_pages();
                    this.fetch_catalog(false, false, cx);
                })),
            theme,
        ))
    }
}
