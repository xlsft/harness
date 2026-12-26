use gpui::{Context, Div, Entity, Subscription, Window, prelude::*, px};
use harness_input::TextInput;
use harness_locales::tt;
use harness_ui::{Theme, button, menu_item, pane, row};
use harness_wire::harness::library::v1::{
    CardFilter, DeleteSavedViewRequest, ListSavedViewsRequest, ListSavedViewsResponse,
    SaveViewRequest,
};

use super::{Issues, Resource, actions::Effect};

pub(super) struct Views {
    pub(super) list: Resource<ListSavedViewsResponse>,
    name: Entity<TextInput>,
    _watch: Subscription,
    confirming: Option<String>,
}

impl Views {
    pub(super) fn new(window: &mut Window, cx: &mut Context<Issues>) -> Self {
        let name = cx.new(|cx| TextInput::single_line(tt("issues.view.name"), window, cx));
        Self {
            list: Resource::default(),
            _watch: cx.observe(&name, |_, _, cx| cx.notify()),
            name,
            confirming: None,
        }
    }
}

impl Issues {
    pub(super) fn load_views(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.views
            .list
            .refresh(cx, |this| &mut this.views.list, async move {
                service.list_saved_views(ListSavedViewsRequest {}).await
            });
    }

    fn apply_view(&mut self, mut filter: CardFilter, window: &mut Window, cx: &mut Context<Self>) {
        if filter.sort.is_empty() {
            filter.sort = "updated".into();
        }
        let project = filter.project_id.clone();
        self.filters
            .query
            .update(cx, |input, cx| input.set_value(&filter.query, window, cx));
        self.filters.labels.update(cx, |input, cx| {
            input.set_value(filter.labels.join(", "), window, cx)
        });
        self.filters.filter = filter;
        self.views.confirming = None;
        if project.is_empty() || project == self.route.project {
            self.load_list(cx);
        } else {
            self.select_project(project, cx);
        }
    }

    fn save_view(&mut self, cx: &mut Context<Self>) {
        let field = self.views.name.read(cx);
        if field.composing() || field.value().trim().is_empty() {
            return;
        }
        let request = SaveViewRequest {
            name: field.value().trim().to_owned(),
            filter: Some(self.current_filter(cx)),
            ..Default::default()
        };
        let service = self.ctx.service.clone();
        self.submit(cx, async move {
            service.save_view(request).await?;
            Ok(Effect::Views)
        });
    }

    pub(super) fn view_controls(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let rows = self
            .views
            .list
            .data()
            .map_or(&[][..], |data| data.views.as_slice());
        let field = self.views.name.read(cx);
        let mut controls = row()
            .flex_none()
            .flex_wrap()
            .gap(px(8.))
            .child(
                pane::select_menu("apply-view", tt("issues.view.title"), theme)
                    .disabled(rows.is_empty())
                    .items(rows.iter().map(|view| {
                        let filter = view.filter.clone().unwrap_or_default();
                        let available = filter.project_id.is_empty()
                            || self
                                .project_rows()
                                .iter()
                                .any(|p| p.id == filter.project_id);
                        menu_item(view.name.clone())
                            .disabled(!available)
                            .on_click(cx.listener(move |this, _, window, cx| {
                                this.apply_view(filter.clone(), window, cx)
                            }))
                    })),
            )
            .child(
                gpui::div()
                    .min_w(px(120.))
                    .flex_1()
                    .child(self.views.name.clone()),
            )
            .child(
                button("save-view", tt("common.action.save"), theme)
                    .disabled(field.composing() || field.value().trim().is_empty())
                    .on_click(cx.listener(|this, _, _, cx| this.save_view(cx))),
            );
        if let Some(view) = rows
            .iter()
            .find(|view| self.views.confirming.as_ref() == Some(&view.id))
        {
            let id = view.id.clone();
            controls = controls
                .child(view.name.clone())
                .child(
                    button("delete-view", tt("common.action.confirm"), theme).on_click(
                        cx.listener(move |this, _, _, cx| {
                            if this.views.confirming.as_ref() != Some(&id) {
                                return;
                            }
                            let service = this.ctx.service.clone();
                            let request = DeleteSavedViewRequest { id: id.clone() };
                            this.submit(cx, async move {
                                service.delete_saved_view(request).await?;
                                Ok(Effect::Views)
                            });
                        }),
                    ),
                )
                .child(
                    button("cancel-view", tt("common.action.cancel"), theme).on_click(cx.listener(
                        |this, _, _, cx| {
                            this.views.confirming = None;
                            cx.notify();
                        },
                    )),
                );
        } else if !rows.is_empty() {
            controls = controls.child(
                pane::select_menu("remove-view", tt("common.action.delete"), theme).items(
                    rows.iter().map(|view| {
                        let id = view.id.clone();
                        menu_item(view.name.clone()).on_click(cx.listener(move |this, _, _, cx| {
                            this.views.confirming = Some(id.clone());
                            cx.notify();
                        }))
                    }),
                ),
            );
        }
        controls
    }
}
