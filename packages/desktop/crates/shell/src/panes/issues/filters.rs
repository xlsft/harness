use std::time::Duration;

use gpui::{Context, Div, Entity, Subscription, Task, Timer, Window, div, prelude::*, px};
use harness_input::{Changed, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, button, menu_item, pane, row};
use harness_wire::harness::library::v1::{
    CardFilter, CardPriority, ListCardsRequest, ListCardsResponse,
};

use super::{Issues, Resource};

const SEARCH_DELAY: Duration = Duration::from_millis(200);
pub(super) const PRIORITIES: [CardPriority; 4] = [
    CardPriority::Urgent,
    CardPriority::High,
    CardPriority::Normal,
    CardPriority::Low,
];

pub(super) fn priority(value: CardPriority) -> &'static str {
    match value {
        CardPriority::Urgent => tt("issues.priority.urgent"),
        CardPriority::High => tt("issues.priority.high"),
        CardPriority::Normal => tt("issues.priority.normal"),
        CardPriority::Low => tt("issues.priority.low"),
        CardPriority::Unspecified => "",
    }
}

pub(super) struct Filters {
    pub(super) cards: Resource<ListCardsResponse>,
    pub(super) active: bool,
    pub(super) query: Entity<TextInput>,
    pub(super) labels: Entity<TextInput>,
    pub(super) filter: CardFilter,
    pending: Option<Task<()>>,
    _changes: Vec<Subscription>,
}

impl Filters {
    pub(super) fn new(window: &mut Window, cx: &mut Context<Issues>) -> Self {
        let query = cx.new(|cx| TextInput::single_line(tt("issues.list.search"), window, cx));
        let labels = cx.new(|cx| TextInput::single_line(tt("issues.card.labels"), window, cx));
        let changes = [&query, &labels]
            .into_iter()
            .map(|field| {
                cx.subscribe(field, |this, _, _: &Changed, cx| {
                    this.filters.pending = Some(cx.spawn(async |view, cx| {
                        Timer::after(SEARCH_DELAY).await;
                        let _ = view.update(cx, |this, cx| this.load_list(cx));
                    }));
                })
            })
            .collect();
        Self {
            query,
            labels,
            _changes: changes,
            pending: None,
            cards: Resource::default(),
            active: false,
            filter: CardFilter {
                sort: "updated".into(),
                ..Default::default()
            },
        }
    }
}

pub(super) fn split_labels(text: &str) -> Vec<String> {
    let mut labels = Vec::new();
    for name in text.split(',').map(str::trim).filter(|s| !s.is_empty()) {
        if !labels.iter().any(|s| s == name) {
            labels.push(name.to_owned());
        }
    }
    labels
}

fn set_priority(filter: &mut CardFilter, value: CardPriority) {
    let mut extra = filter
        .priorities
        .iter()
        .copied()
        .skip(1)
        .collect::<Vec<_>>();
    if value != CardPriority::Unspecified {
        extra.retain(|item| *item != value as i32);
        extra.insert(0, value as i32);
    }
    filter.priorities = extra;
}

impl Issues {
    pub(super) fn current_filter(&self, cx: &Context<Self>) -> CardFilter {
        CardFilter {
            project_id: self.route.project.clone(),
            query: self.filters.query.read(cx).value().into(),
            labels: split_labels(self.filters.labels.read(cx).value()),
            ..self.filters.filter.clone()
        }
    }

    pub(super) fn load_list(&mut self, cx: &mut Context<Self>) {
        self.filters.pending = None;
        if !self.filters.active || self.route.project.is_empty() {
            self.filters.cards.cancel();
            return;
        }
        let request = ListCardsRequest {
            filter: Some(self.current_filter(cx)),
            ..Default::default()
        };
        let service = self.ctx.service.clone();
        self.filters
            .cards
            .refresh(cx, |this| &mut this.filters.cards, async move {
                service.list_cards(request).await
            });
    }

    pub(super) fn render_list(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let filter = &self.filters.filter;
        let current = filter.priorities().next().unwrap_or_default();
        let priority_label = |value| {
            if value == CardPriority::Unspecified {
                tt("issues.priority.any")
            } else {
                priority(value)
            }
        };
        let priorities = pane::select_menu("issue-priority", priority_label(current), theme).items(
            std::iter::once(CardPriority::Unspecified)
                .chain(PRIORITIES)
                .map(|value| {
                    menu_item(priority_label(value))
                        .selected(value == current)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            set_priority(&mut this.filters.filter, value);
                            this.load_list(cx);
                        }))
                }),
        );
        let sorts = [
            ("updated", tt("issues.sort.updated")),
            ("created", tt("issues.sort.created")),
            ("priority", tt("issues.card.priority")),
            ("due", tt("issues.card.due")),
        ];
        let sort = pane::select_menu(
            "issue-sort",
            sorts
                .iter()
                .find(|(id, _)| *id == filter.sort)
                .unwrap_or(&sorts[0])
                .1,
            theme,
        )
        .items(sorts.map(|(id, label)| {
            menu_item(label)
                .selected(filter.sort == id)
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.filters.filter.sort = id.into();
                    this.load_list(cx);
                }))
        }));
        let mine = filter.assignee_ids.iter().any(|id| id == "me");
        let body = pane::body("issue-list", theme)
            .child(self.view_controls(theme, cx))
            .child(pane::field(
                tt("issues.list.search"),
                self.filters.query.clone(),
                theme,
            ))
            .child(pane::field(
                tt("issues.card.labels"),
                self.filters.labels.clone(),
                theme,
            ))
            .child(
                row()
                    .flex_none()
                    .flex_wrap()
                    .gap(px(12.))
                    .child(priorities)
                    .child(sort)
                    .child(
                        button("issue-mine", tt("issues.list.mine"), theme)
                            .selected(mine)
                            .on_click(cx.listener(move |this, _, _, cx| {
                                let ids = &mut this.filters.filter.assignee_ids;
                                ids.retain(|id| id != "me");
                                if !mine {
                                    ids.push("me".into());
                                }
                                this.load_list(cx);
                            })),
                    ),
            );
        let rows = self
            .filters
            .cards
            .data()
            .map_or(&[][..], |data| data.cards.as_slice());
        pane::frame(theme).child(
            body.when(!self.filters.cards.loading() && rows.is_empty(), |view| {
                view.child(div().text_color(theme.muted).child(tt("issues.list.empty")))
            })
            .children(rows.iter().map(|card| self.card_row(card, theme, cx))),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::{CardFilter, CardPriority, set_priority};
    #[test]
    fn changing_priority_retains_additional_saved_conditions() {
        let mut filter = CardFilter {
            blocked: true,
            priorities: vec![CardPriority::High as i32, CardPriority::Low as i32],
            ..Default::default()
        };
        set_priority(&mut filter, CardPriority::Urgent);
        assert_eq!(
            filter.priorities,
            [CardPriority::Urgent as i32, CardPriority::Low as i32]
        );
        set_priority(&mut filter, CardPriority::Low);
        assert_eq!(filter.priorities, [CardPriority::Low as i32]);
        assert!(filter.blocked);
    }
}
