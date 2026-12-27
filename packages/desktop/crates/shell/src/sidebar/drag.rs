//! A virtual history drop target covers every visible row of a group.

use super::{
    index::Row,
    order::{HistoryDrag, Kind},
};
use crate::Shell;
use gpui::{
    Bounds, Context, DragMoveEvent, ListState, Pixels, Point, canvas, div, list, prelude::*, px,
};
use harness_ui::Theme;
use std::{cell::Cell, rc::Rc};

const HISTORY_PADDING: f32 = 11.;

struct Target<'a> {
    key: &'a str,
    after: bool,
    marker: Bounds<Pixels>,
}

impl HistoryDrag {
    fn target(&self, state: &ListState, position: Point<Pixels>) -> Option<Target<'_>> {
        let viewport = state.viewport_bounds();
        if !viewport.contains(&position) {
            return None;
        }
        // GPUI ListState item bounds omit the list's own top padding.
        let start = state.logical_scroll_top().item_ix;
        let mut index = start;
        loop {
            let bounds = state.bounds_for_item(index)?;
            if position.y < bounds.top() + px(HISTORY_PADDING) {
                return None;
            }
            if position.y < bounds.bottom() + px(HISTORY_PADDING) {
                break;
            }
            index += 1;
        }
        let (key, top, bottom, gap) = match &self.kind {
            Kind::Session(_) => {
                let row = self.rows.get(index)?;
                let key = self.sibling(row)?;
                let bounds = state.bounds_for_item(index)?;
                let extra = if matches!(row, Row::Session { first: true, .. }) {
                    14.
                } else {
                    0.
                };
                (
                    key,
                    bounds.top() + px(HISTORY_PADDING + extra),
                    bounds.bottom() + px(HISTORY_PADDING),
                    0.,
                )
            }
            Kind::Group(_) => {
                let first = self
                    .rows
                    .get(..=index)?
                    .iter()
                    .rposition(|row| matches!(row, Row::Heading { .. }))?;
                let key = self.sibling(&self.rows[first])?;
                let last = self.rows[first + 1..]
                    .iter()
                    .position(|row| matches!(row, Row::Heading { .. }))
                    .map_or(self.rows.len() - 1, |next| first + next);
                let top = state
                    .bounds_for_item(first)
                    .map_or(viewport.top(), |b| b.top() + px(HISTORY_PADDING + 14.));
                let bottom = state
                    .bounds_for_item(last)
                    .map_or(viewport.bottom(), |b| b.bottom() + px(HISTORY_PADDING));
                (key, top, bottom, 4.)
            }
        };
        if key == self.key || position.y < top {
            return None;
        }
        let after = position.y > (top + bottom) / 2.;
        let mut marker = viewport;
        marker.origin.x += px(5.);
        marker.size.width -= px(10.);
        marker.size.height = px(2.);
        marker.origin.y = if after {
            bottom + px(gap - 2.)
        } else {
            top - px(gap)
        };
        Some(Target { key, after, marker })
    }
}

impl Shell {
    pub(super) fn history(&self, cx: &mut Context<Self>) -> impl IntoElement {
        let rows = self.sidebar.history_rows(&self.sessions);
        let visible = rows.clone();
        let state = self.sidebar.history.list.clone();
        let marker = Rc::new(Cell::new(None));
        let preview = marker.clone();
        div()
            .relative()
            .flex_1()
            .min_h_0()
            .overflow_hidden()
            .child(
                list(
                    state.clone(),
                    cx.processor(move |this, index, _, cx| this.history_row(&rows[index], cx)),
                )
                .size_full()
                .py(px(HISTORY_PADDING)),
            )
            .on_drag_move(
                cx.listener(|this, event: &DragMoveEvent<HistoryDrag>, _, cx| {
                    let drag = event.drag(cx);
                    if !Rc::ptr_eq(&drag.rows, &this.sidebar.history_rows(&this.sessions)) {
                        return;
                    }
                    let y = event.event.position.y;
                    let offset = if y < event.bounds.top() + px(24.) {
                        -12.
                    } else if y > event.bounds.bottom() - px(24.) {
                        12.
                    } else {
                        return;
                    };
                    this.sidebar.history.list.scroll_by(px(offset));
                    cx.notify();
                }),
            )
            .drag_over::<HistoryDrag>(move |style, drag, window, _| {
                if Rc::ptr_eq(&drag.rows, &visible) {
                    marker.set(
                        drag.target(&state, window.mouse_position())
                            .map(|target| target.marker),
                    );
                }
                style
            })
            .on_drop(cx.listener(|this, drag: &HistoryDrag, window, cx| {
                let sidebar = &mut this.sidebar;
                if Rc::ptr_eq(&drag.rows, &sidebar.history_rows(&this.sessions))
                    && let Some(target) =
                        drag.target(&sidebar.history.list, window.mouse_position())
                    && sidebar
                        .order
                        .place(sidebar.grouping, drag, target.key, target.after)
                {
                    sidebar.history.invalidate();
                    cx.notify();
                }
            }))
            .child(
                canvas(
                    |_, _, _| (),
                    move |_, _, window, _| {
                        if let Some(bounds) = preview.take() {
                            window.paint_quad(gpui::fill(bounds, Theme::current().accent));
                        }
                    },
                )
                .absolute()
                .inset_0(),
            )
    }
}
