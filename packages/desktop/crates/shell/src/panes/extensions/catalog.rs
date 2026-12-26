mod detail;
pub(super) use detail::audits;
mod filters;

use super::{Extensions, Listing, Resource, Tab};
use gpui::{
    AnyElement, Context, Entity, SharedString, Subscription, Timer, Window, div, prelude::*,
};
use harness_input::{Changed, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, button, pane};
use harness_wire::harness::agent::v1::{
    DiscoverExtensionsRequest, DiscoverExtensionsResponse, ExtensionKind, GetExternalSkillResponse,
    ListExtensionConnectorsRequest,
};
use std::time::Duration;

const SEARCH_DELAY: Duration = Duration::from_millis(250);

pub(super) struct Catalog {
    search: Entity<TextInput>,
    request: DiscoverExtensionsRequest,
    previous: Vec<DiscoverExtensionsRequest>,
    external: Resource<GetExternalSkillResponse>,
    pub(super) admin: Resource<bool>,
    _watch: Subscription,
}

impl Catalog {
    pub(super) fn new(window: &mut Window, cx: &mut Context<Extensions>) -> Self {
        let search = cx.new(|cx| TextInput::single_line(tt("common.action.search"), window, cx));
        let watch = cx.subscribe(&search, |this, field, _: &Changed, cx| {
            if this.tab != Tab::Discover || this.save.loading() || field.read(cx).composing() {
                return;
            }
            this.catalog.request.query = field.read(cx).value().trim().to_owned();
            this.catalog.reset_pages();
            this.fetch_catalog(true, false, cx);
        });
        Self {
            search,
            request: DiscoverExtensionsRequest {
                kind: ExtensionKind::Connector as i32,
                hide_installed: true,
                ..Default::default()
            },
            previous: Vec::new(),
            external: Resource::default(),
            admin: Resource::default(),
            _watch: watch,
        }
    }

    fn reset_pages(&mut self) {
        self.previous.clear();
        self.request.section.clear();
        self.request.cursor.clear();
    }

    pub(super) fn clear(&mut self) {
        self.external.clear();
        self.admin.clear();
    }
}

fn page(
    request: &DiscoverExtensionsRequest,
    section: &str,
    cursor: &str,
) -> DiscoverExtensionsRequest {
    DiscoverExtensionsRequest {
        section: section.to_owned(),
        cursor: cursor.to_owned(),
        ..request.clone()
    }
}

impl Extensions {
    pub(super) fn fetch_catalog(&mut self, debounce: bool, refresh: bool, cx: &mut Context<Self>) {
        if self.tab != Tab::Discover || self.save.loading() {
            return;
        }
        self.selected = None;
        self.catalog.external.clear();
        self.save.clear();
        let request = DiscoverExtensionsRequest {
            cwd: self.folder.clone(),
            refresh,
            ..self.catalog.request.clone()
        };
        if request.kind() == ExtensionKind::Connector
            && !self.catalog.admin.loading()
            && self.catalog.admin.data().is_none()
        {
            let service = self.ctx.service.clone();
            let cwd = self.folder.clone();
            self.catalog
                .admin
                .load(cx, |this| &mut this.catalog.admin, async move {
                    service
                        .list_extension_connectors(ListExtensionConnectorsRequest { cwd })
                        .await
                        .map(|list| list.can_manage_org)
                });
        }
        let service = self.ctx.service.clone();
        self.listing.load(cx, |this| &mut this.listing, async move {
            if debounce {
                Timer::after(SEARCH_DELAY).await;
            }
            service
                .discover_extensions(request)
                .await
                .map(|response| Listing::Discover(Box::new(response)))
        });
    }

    pub(super) fn discover(
        &self,
        data: &DiscoverExtensionsResponse,
        theme: Theme,
        cx: &Context<Self>,
    ) -> AnyElement {
        let mut body =
            pane::body("discover-extensions", theme).child(self.filters(data, theme, cx));
        if !self.catalog.previous.is_empty() {
            body = body.child(
                button("discover-back", tt("common.action.back"), theme)
                    .disabled(self.save.loading())
                    .on_click(cx.listener(|this, _, _, cx| {
                        if let Some(previous) = this.catalog.previous.pop() {
                            this.catalog.request = previous;
                            this.fetch_catalog(false, false, cx);
                        }
                    })),
            );
        }
        for problem in [&data.registry_problem, &data.external_problem] {
            if !problem.is_empty() {
                body = body.child(div().text_color(theme.warn).child(problem.clone()));
            }
        }
        if data.external_blocked_by_policy {
            body = body.child(tt("extensions.catalog.blocked"));
        }
        if let Some(item) = &data.featured {
            body = body
                .child(pane::section(tt("extensions.catalog.featured"), theme))
                .child(self.catalog_item(item, "featured", theme, cx));
        }
        if data.featured.is_none() && data.sections.iter().all(|s| s.items.is_empty()) {
            body = body.child(pane::empty("box", tt("common.search.empty"), "", theme));
        }
        for section in &data.sections {
            body = body.child(pane::section(section.title.clone(), theme));
            for item in &section.items {
                body = body.child(self.catalog_item(item, &section.key, theme, cx));
            }
            let more = section.total as usize > section.items.len()
                && self.catalog.request.section.is_empty();
            if more || !section.next_cursor.is_empty() {
                let next = page(
                    &self.catalog.request,
                    &section.key,
                    if more { "" } else { &section.next_cursor },
                );
                body = body.child(
                    button(
                        SharedString::from(format!("next-{}", section.key)),
                        tt("common.action.loadMore"),
                        theme,
                    )
                    .disabled(self.save.loading())
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.catalog
                            .previous
                            .push(std::mem::replace(&mut this.catalog.request, next.clone()));
                        this.fetch_catalog(false, false, cx);
                    })),
                );
            }
        }
        body.into_any_element()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn paging_preserves_search_and_filters_without_changing_previous_query() {
        let original = DiscoverExtensionsRequest {
            query: "calendar".into(),
            source: "market".into(),
            hide_installed: true,
            ..Default::default()
        };
        let next = page(&original, "connectors", "cursor");
        assert_eq!(next.query, "calendar");
        assert_eq!(next.source, "market");
        assert!(next.hide_installed);
        assert_eq!(next.cursor, "cursor");
        assert_eq!(next.section, "connectors");
        assert!(original.section.is_empty());
    }
}
