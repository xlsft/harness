//! A drag moves the owning view in the tree without recreating its entity.
use super::{
    Pane, Shell,
    tree::{Region, Tree},
};
use gpui::{
    AnyElement, Bounds, Context, CursorStyle, DragMoveEvent, Empty, Pixels, canvas, div,
    prelude::*, px, relative,
};
use harness_locales::tt;
use harness_ui::{Theme, column, icon_button, pane};
use std::{cell::Cell, rc::Rc};

struct Move(Pane);
struct Resize(usize);

impl Shell {
    pub(super) fn pane_tab(
        &self,
        pane: Pane,
        theme: Theme,
        cx: &Context<Self>,
    ) -> impl IntoElement {
        pane::tab(
            ("pane-tab", pane as usize),
            pane.title(),
            self.panes.active() == Some(pane),
            theme,
        )
        .debug_selector(move || format!("pane-tab-{}", pane.id()))
        .on_click(cx.listener(move |this, _, window, cx| this.open_pane(pane, window, cx)))
        .on_drag(Move(pane), |_, _, _, cx| cx.new(|_| Empty))
        .drag_over::<Move>(move |style, _, _, _| style.bg(theme.hover))
        .on_drop(cx.listener(move |this, source: &Move, _, cx| {
            this.panes.layout.reorder(source.0, pane);
            cx.notify();
        }))
    }

    pub(super) fn pane_tree(
        &self,
        node: &Tree,
        path: usize,
        theme: Theme,
        cx: &Context<Self>,
    ) -> AnyElement {
        let Tree::Split {
            row: horizontal,
            share,
            first,
            second,
        } = node
        else {
            let Tree::Leaf(id) = node else { unreachable!() };
            return self.pane_leaf(*id, true, theme, cx);
        };
        let horizontal = *horizontal;
        let grip = if horizontal {
            pane::resize_handle(("pane-divider", path), theme)
        } else {
            column()
                .id(("pane-divider", path))
                .flex_none()
                .h(px(6.))
                .w_full()
                .justify_center()
                .cursor(CursorStyle::ResizeUpDown)
                .hover(|style| style.bg(theme.hover))
                .active(|style| style.bg(theme.accent))
                .child(div().h(px(1.)).w_full().bg(theme.divider))
        };
        let group = if horizontal {
            div().flex().flex_row()
        } else {
            column()
        };
        group
            .size_full()
            .min_w_0()
            .min_h_0()
            .overflow_hidden()
            .on_drag_move(
                cx.listener(move |this, event: &DragMoveEvent<Resize>, _, cx| {
                    if event.drag(cx).0 != path {
                        return;
                    }
                    let delta = event.event.position - event.bounds.origin;
                    let share = if horizontal {
                        delta.x / event.bounds.size.width
                    } else {
                        delta.y / event.bounds.size.height
                    };
                    if share.is_finite()
                        && let Some(tree) = this.panes.layout.tree.as_mut()
                    {
                        tree.resize(path, share);
                        cx.notify();
                    }
                }),
            )
            .child(
                div()
                    .flex_none()
                    .flex_basis(relative(*share))
                    .min_w_0()
                    .min_h_0()
                    .overflow_hidden()
                    .child(self.pane_tree(first, path * 2, theme, cx)),
            )
            .child(
                grip.debug_selector(move || format!("pane-divider-{path}"))
                    .on_drag(Resize(path), |_, _, _, cx| cx.new(|_| Empty)),
            )
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .min_h_0()
                    .overflow_hidden()
                    .child(self.pane_tree(second, path * 2 + 1, theme, cx)),
            )
            .into_any_element()
    }

    pub(super) fn pane_leaf(
        &self,
        id: Pane,
        expandable: bool,
        theme: Theme,
        cx: &Context<Self>,
    ) -> AnyElement {
        let expanded = self.panes.active() == Some(id) && self.panes.layout.expanded.contains(&id);
        let header = pane::header(id.title(), theme)
            .id("pane-title")
            .debug_selector(move || format!("pane-title-{}", id.id()))
            .on_drag(Move(id), |_, _, _, cx| cx.new(|_| Empty))
            .when(expandable, |header| {
                header.child(
                    icon_button(
                        "expand-pane",
                        if expanded { "arrow-left" } else { "full" },
                        if expanded {
                            tt("workspace.pane.restore")
                        } else {
                            tt("workspace.pane.expand")
                        },
                        theme,
                    )
                    .on_click(cx.listener(move |this, _, window, cx| {
                        if expanded {
                            this.panes.layout.expanded.remove(&id);
                        } else {
                            this.panes.layout.expanded.insert(id);
                        }
                        this.open_pane(id, window, cx);
                    })),
                )
            })
            .child(
                icon_button("close-pane", "x", tt("workspace.pane.close"), theme).on_click(
                    cx.listener(move |this, _, window, cx| this.close_pane(id, window, cx)),
                ),
            );
        let bounds = Rc::new(Cell::new(Bounds::<Pixels>::default()));
        let measure = bounds.clone();
        let preview = bounds.clone();
        column()
            .id(("pane", id as usize))
            .relative()
            .size_full()
            .min_w_0()
            .min_h_0()
            .overflow_hidden()
            .debug_selector(move || format!("pane-leaf-{}", id.id()))
            .child(
                canvas(move |bounds, _, _| measure.set(bounds), |_, _, _, _| {})
                    .absolute()
                    .inset_0(),
            )
            .drag_over::<Move>(move |style, source, window, _| {
                if source.0 == id {
                    return style;
                }
                let style = style.border_color(theme.accent);
                match Region::at(preview.get(), window.mouse_position()) {
                    Region::Top => style.border_t_2(),
                    Region::Bottom => style.border_b_2(),
                    Region::Left => style.border_l_2(),
                    Region::Right => style.border_r_2(),
                    Region::Center => style.border_2(),
                }
            })
            .on_drop(cx.listener(move |this, source: &Move, window, cx| {
                let region = Region::at(bounds.get(), window.mouse_position());
                this.panes.layout.place(source.0, id, region);
                cx.notify();
            }))
            .child(header)
            .child(
                div()
                    .flex_1()
                    .min_h_0()
                    .w_full()
                    .children(self.panes.views.get(&id).cloned()),
            )
            .into_any_element()
    }
}
