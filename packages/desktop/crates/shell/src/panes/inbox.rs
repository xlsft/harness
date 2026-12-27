//! Window-local inbox snapshots with a virtual list across local and remote sessions.

mod actions;
mod card;
mod live;
#[cfg(test)]
#[path = "inbox/test/fixtures/live.rs"]
mod live_test;
mod pages;
#[cfg(test)]
mod tests;
mod text;

use std::collections::{HashMap, HashSet};

use gpui::{
    AnyElement, AnyView, App, Context, ListAlignment, ListScrollEvent, ListState, Window, div,
    list, prelude::*, px,
};
use harness_locales::{format_tt, tt};
use harness_ui::{LoaderSize, Theme, button, column, icon, icon_button, loading_mark, pane, row};
use harness_wire::harness::agent::v1::{InboxGroup, ListInboxRequest, ListInboxResponse};

use super::{PaneContext, resource::Resource};
use actions::Lock;
use pages::{GROUPS, Pages};

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Inbox>| {
        let list = ListState::new(0, ListAlignment::Top, px(600.));
        list.set_scroll_handler(cx.listener(|this, event: &ListScrollEvent, _, cx| {
            if event.visible_range.end.saturating_add(5) >= this.pages.len(this.filter)
                && this.read.error().is_none()
            {
                this.load_more(cx);
            }
        }));
        let mut inbox = Inbox {
            ctx,
            list,
            live: live::Live::default(),
            pages: Pages::default(),
            read: Resource::default(),
            writes: HashMap::new(),
            filter: None,
            expanded: HashSet::new(),
        };
        inbox.refresh(cx);
        inbox.watch(cx);
        inbox
    })
    .into()
}

struct Inbox {
    ctx: PaneContext,
    list: ListState,
    live: live::Live,
    pages: Pages,
    read: Resource<Vec<(InboxGroup, ListInboxResponse)>>,
    writes: HashMap<Lock, Resource<bool>>,
    filter: Option<InboxGroup>,
    expanded: HashSet<String>,
}

impl Inbox {
    fn refresh(&mut self, cx: &mut Context<Self>) {
        self.read_pages(None, cx);
    }

    fn retry(&mut self, cx: &mut Context<Self>) {
        self.writes.retain(|_, write| write.loading());
        self.refresh(cx);
    }

    fn load_more(&mut self, cx: &mut Context<Self>) {
        if !self.read.loading()
            && let Some(next) = self.pages.next(self.filter)
        {
            self.read_pages(Some(next), cx);
        }
    }

    fn read_pages(&mut self, next: Option<ListInboxRequest>, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        let reset = next.is_none();
        self.live.pending.clear();
        self.read.load_then(
            cx,
            |this| &mut this.read,
            async move {
                if let Some(request) = next {
                    return Ok(vec![(request.group(), service.list_inbox(request).await?)]);
                }
                let mut pages = Vec::with_capacity(GROUPS.len());
                for group in GROUPS {
                    let request = ListInboxRequest {
                        group: group as i32,
                        ..Default::default()
                    };
                    pages.push((group, service.list_inbox(request).await?));
                }
                Ok(pages)
            },
            move |this, cx| {
                if reset {
                    this.pages = Pages::default();
                    this.writes
                        .retain(|_, write| write.loading() || write.error().is_some());
                }
                for (group, page) in this.read.take().unwrap_or_default() {
                    this.pages.add(group, page);
                }
                for (change, counts) in this.live.pending.drain(..) {
                    this.pages.apply(change, counts);
                }
                if reset {
                    this.list.reset(this.pages.len(this.filter));
                } else {
                    this.resize();
                }
                if this.list.item_count() == 0 {
                    this.load_more(cx);
                }
            },
        );
    }

    fn resize(&self) {
        let anchor = self.list.logical_scroll_top();
        self.list
            .splice(0..self.list.item_count(), self.pages.len(self.filter));
        self.list.scroll_to(anchor);
    }

    fn render_row(&self, index: usize, cx: &mut Context<Self>) -> AnyElement {
        let theme = Theme::current();

        let Some((group, item)) = self.pages.row(self.filter, index) else {
            return div().into_any_element();
        };
        if let Some(item) = item {
            // A virtual list advances by the measured root height, excluding its margins.
            return column()
                .w_full()
                .pb(px(8.))
                .child(self.card(item, cx))
                .into_any_element();
        }
        let (total, unread) = self.pages.count(group);
        let (glyph, tint) = match group {
            InboxGroup::Failed => ("alert", theme.bad),
            InboxGroup::Finished => ("check", theme.ok),
            InboxGroup::Running => ("play", theme.accent),
            _ => ("clock", theme.accent),
        };
        row()
            .w_full()
            .gap(px(8.))
            .pb(px(8.))
            .pt(px(if index == 0 { 0. } else { 16. }))
            .child(icon(glyph, 14., tint))
            .child(
                div()
                    .text_size(px(14.))
                    .font_weight(gpui::FontWeight::SEMIBOLD)
                    .text_color(theme.strong)
                    .child(text::group_title(group)),
            )
            .child(
                div()
                    .flex_1()
                    .text_color(theme.muted)
                    .child(total.to_string()),
            )
            .when(unread > 0, |view| {
                view.child(
                    div()
                        .text_color(theme.accent)
                        .child(format_tt("inbox.unreadCount", &[&unread])),
                )
            })
            .into_any_element()
    }
}

impl Render for Inbox {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let tabs = row()
            .id("inbox-tabs")
            .h_full()
            .flex_1()
            .min_w_0()
            .overflow_x_scroll()
            .children(
                std::iter::once(None)
                    .chain(GROUPS.map(Some))
                    .enumerate()
                    .map(|(index, filter)| {
                        let label = filter.map_or_else(
                            || tt("common.filter.all").to_owned(),
                            |group| {
                                format!(
                                    "{} {}",
                                    text::group_title(group),
                                    self.pages.count(group).0
                                )
                            },
                        );
                        pane::tab(("inbox-tab", index), label, filter == self.filter).on_click(
                            cx.listener(move |this, _, _, cx| {
                                this.filter = filter;
                                this.list.reset(this.pages.len(filter));
                                if this.list.item_count() == 0 {
                                    this.load_more(cx);
                                }
                                cx.notify();
                            }),
                        )
                    }),
            );
        let toolbar = pane::toolbar()
            .child(tabs)
            .when(self.read.loading(), |bar| {
                bar.child(loading_mark("refreshing-inbox", LoaderSize::Inline))
            })
            .child(
                icon_button("refresh-inbox", "refresh", tt("common.action.refresh"))
                    .disabled(self.read.loading())
                    .on_click(cx.listener(|this, _, _, cx| this.retry(cx))),
            );
        let mut frame = pane::frame().child(toolbar);
        if let Some(error) = self
            .read
            .error()
            .or_else(|| self.writes.values().find_map(Resource::error))
            .or(self.live.error.as_deref())
        {
            frame = frame.child(
                pane::retry(
                    error.to_owned(),
                    cx.listener(|this, _, _, cx| this.retry(cx)),
                )
                .flex_none(),
            );
        }
        if self.pages.len(self.filter) == 0 {
            if self.read.loading() {
                return frame.child(pane::loading());
            }
            if self.read.error().is_some() {
                return frame;
            }
            let empty = if self.filter.is_some() {
                tt("inbox.group.empty")
            } else {
                tt("inbox.empty.title")
            };
            return frame.child(pane::empty("", empty, tt("inbox.empty.description")));
        }
        frame
            .child(
                list(
                    self.list.clone(),
                    cx.processor(move |this, index, _, cx| this.render_row(index, cx)),
                )
                .flex_1()
                .min_h_0()
                .mx(px(12.))
                .py(px(12.)),
            )
            .when(self.pages.next(self.filter).is_some(), |frame| {
                frame.child(
                    button("inbox-more", tt("common.action.loadMore"))
                        .disabled(self.read.loading())
                        .on_click(cx.listener(|this, _, _, cx| this.load_more(cx))),
                )
            })
    }
}
