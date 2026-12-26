//! A drag moves the owning view in the tree without recreating its entity.
use super::{
    Pane, PaneContext, Shell,
    tree::{Region, Tree},
};
use gpui::{
    AnyElement, App, Bounds, Context, CursorStyle, Div, DragMoveEvent, ElementId, Empty,
    FontWeight, Pixels, Stateful, WeakEntity, WindowControlArea, canvas, div, prelude::*, px,
    relative,
};
use harness_locales::tt;
use harness_ui::{Theme, column, icon_button, pane, row};
use std::{cell::Cell, rc::Rc};

struct Move(Pane);
struct Resize(usize);

impl PaneContext {
    pub(crate) fn workspace_header(
        &self,
        id: Pane,
        header: pane::WorkspaceHeader,
        cx: &App,
    ) -> Stateful<Div> {
        let expanded = self
            .shell
            .upgrade()
            .is_some_and(|shell| shell.read(cx).panes.layout.expanded.contains(&id));
        workspace_header(
            self.shell.clone(),
            id,
            |controls| header.controls(id.title(), controls),
            expanded,
        )
    }
}

fn workspace_header(
    shell: WeakEntity<Shell>,
    id: Pane,
    header: impl FnOnce(Div) -> Div,
    expanded: bool,
) -> Stateful<Div> {
    let controls = row()
        .flex_none()
        .gap(px(2.))
        .pl(px(2.))
        .when(!expanded, |controls| {
            let shell = shell.clone();
            controls.child(
                icon_button("expand-pane", "full", tt("workspace.pane.expand"))
                    .hit_size(30.)
                    .on_click(move |_, window, cx| {
                        let _ = shell.update(cx, |this, cx| {
                            if this.pane_available(id) {
                                this.panes.layout.expanded.insert(id);
                                this.open_pane(id, window, cx);
                            }
                        });
                    }),
            )
        })
        .child(
            icon_button("close-pane", "x", tt("workspace.pane.close"))
                .hit_size(30.)
                .on_click(move |_, window, cx| {
                    let _ = shell.update(cx, |this, cx| this.close_pane(id, window, cx));
                }),
        );
    header(controls)
        .id("pane-title")
        .debug_selector(move || format!("pane-title-{}", id.id()))
        .when(!expanded, |header| {
            header.on_drag(Move(id), |_, _, _, cx| cx.new(|_| Empty))
        })
}

pub(super) fn divider(id: impl Into<ElementId>, horizontal: bool) -> Stateful<Div> {
    let theme = Theme::current();
    // Four points of pointer tolerance on both sides of the one-point visual divider.
    div()
        .id(id)
        .group("split-grip")
        .flex_none()
        .flex()
        .justify_center()
        .items_center()
        .when(horizontal, |grip| {
            grip.w(px(9.))
                .mx(px(-4.))
                .h_full()
                .cursor(CursorStyle::ResizeLeftRight)
        })
        .when(!horizontal, |grip| {
            grip.h(px(9.))
                .my(px(-4.))
                .w_full()
                .cursor(CursorStyle::ResizeUpDown)
        })
        .child(
            div()
                .id("split-line")
                .bg(theme.divider)
                .when(horizontal, |line| line.w(px(1.)).h_full())
                .when(!horizontal, |line| line.h(px(1.)).w_full())
                .group_hover("split-grip", |line| line.bg(theme.accent))
                .group_active("split-grip", |line| line.bg(theme.accent)),
        )
}

impl Shell {
    pub(super) fn full_header(&self, id: Pane, cx: &Context<Self>) -> Div {
        let theme = Theme::current();
        row()
            .h(px(44.))
            .flex_none()
            .gap(px(6.))
            .pl(px(92.))
            .pr(px(16.))
            .border_b_1()
            .border_color(theme.line)
            .child(
                icon_button("restore-pane", "arrow-left", tt("workspace.pane.restore")).on_click(
                    cx.listener(move |this, _, _, cx| {
                        this.panes.layout.expanded.remove(&id);
                        cx.notify();
                    }),
                ),
            )
            .child(
                div()
                    .flex_1()
                    .h_full()
                    .min_w_0()
                    .truncate()
                    .window_control_area(WindowControlArea::Drag)
                    .text_size(px(13.5))
                    .line_height(px(44.))
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.strong)
                    .child(id.title()),
            )
    }

    pub(super) fn pane_tree(&self, node: &Tree, path: usize, cx: &Context<Self>) -> AnyElement {
        let Tree::Split {
            row: horizontal,
            share,
            first,
            second,
        } = node
        else {
            let Tree::Leaf(id) = node else { unreachable!() };
            return self.pane_leaf(*id, cx);
        };
        let horizontal = *horizontal;
        let grip = divider(("pane-divider", path), horizontal);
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
                    .child(self.pane_tree(first, path * 2, cx)),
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
                    .child(self.pane_tree(second, path * 2 + 1, cx)),
            )
            .into_any_element()
    }

    pub(super) fn pane_leaf(&self, id: Pane, cx: &Context<Self>) -> AnyElement {
        let theme = Theme::current();

        let expanded = self.panes.active() == Some(id) && self.panes.layout.expanded.contains(&id);
        let embedded = matches!(
            id,
            Pane::Browser | Pane::Terminal | Pane::SideChats | Pane::Files
        );
        let bounds = Rc::new(Cell::new(Bounds::<Pixels>::default()));
        let measure = bounds.clone();
        let region = Rc::new(Cell::new(None));
        let preview = region.clone();
        let target = bounds.clone();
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
                    style.opacity(0.5)
                } else {
                    region.set(Some(Region::at(target.get(), window.mouse_position())));
                    style
                }
            })
            .on_drop(cx.listener(move |this, source: &Move, window, cx| {
                let region = Region::at(bounds.get(), window.mouse_position());
                this.panes.layout.place(source.0, id, region);
                cx.notify();
            }))
            .when(!embedded, |view| {
                view.child(workspace_header(
                    cx.weak_entity(),
                    id,
                    |controls| pane::header(id.title()).child(controls),
                    expanded,
                ))
            })
            .child(
                div()
                    .flex_1()
                    .min_h_0()
                    .w_full()
                    .children(self.panes.views.get(&id).cloned()),
            )
            .child(
                canvas(
                    |_, _, _| (),
                    move |mut bounds, _, window, _| {
                        let Some(region) = preview.take() else {
                            return;
                        };
                        match region {
                            Region::Left | Region::Right => {
                                bounds.size.width = bounds.size.width / 2.;
                                if region == Region::Right {
                                    bounds.origin.x += bounds.size.width;
                                }
                            }
                            Region::Top | Region::Bottom => {
                                bounds.size.height = bounds.size.height / 2.;
                                if region == Region::Bottom {
                                    bounds.origin.y += bounds.size.height;
                                }
                            }
                            Region::Center => {}
                        }
                        window.paint_quad(gpui::quad(
                            bounds,
                            px(0.),
                            gpui::Rgba {
                                a: 0.15,
                                ..theme.accent
                            },
                            px(1.),
                            theme.accent,
                            gpui::BorderStyle::Solid,
                        ));
                    },
                )
                .absolute()
                .inset_0(),
            )
            .into_any_element()
    }
}
