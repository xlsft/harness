use std::{cell::OnceCell, collections::HashSet, hash::Hash, rc::Rc};

use gpui::{App, Div, ElementId, FocusHandle, IntoElement, Stateful, Window, prelude::*};
use harness_locales::{format_tt, tt};

use crate::{Menu, menu, menu_item};

/// Pane-local pinning state. The owner keeps its native tab order.
pub struct TabMenu<Id> {
    pins: HashSet<Id>,
    scroll: gpui::ScrollHandle,
    focus: OnceCell<FocusHandle>,
    visible: Option<(Id, usize)>,
    duplicate: bool,
}

impl<Id> Default for TabMenu<Id> {
    fn default() -> Self {
        Self {
            pins: HashSet::new(),
            scroll: gpui::ScrollHandle::new(),
            visible: None,
            focus: OnceCell::new(),
            duplicate: false,
        }
    }
}

/// A tab operation. Persistence, cancellation and destructive confirmation belong to the pane.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum TabCommand<Id> {
    /// Move a tab between the pinned and ordinary groups.
    Pin(Id, bool),
    /// Open another tab from the selected source.
    Duplicate(Id),
    /// Close one tab, or an explicitly confirmed group in display order.
    Close(Vec<Id>),
}

impl<Id: Clone + Eq + Hash + 'static> TabMenu<Id> {
    /// Enable duplication for workspaces that can recreate a tab from its source.
    pub fn with_duplicate(mut self) -> Self {
        self.duplicate = true;
        self
    }

    /// Sort pinned tabs first while retaining source order within each group.
    pub fn order(&mut self, ids: impl IntoIterator<Item = Id>) -> Vec<Id> {
        let (mut pinned, others): (Vec<_>, Vec<_>) =
            ids.into_iter().partition(|id| self.pinned(id));
        self.pins.retain(|id| pinned.contains(id));
        pinned.extend(others);
        pinned
    }

    /// Reveal selection changes within the strip without moving any enclosing pane.
    pub fn reveal(&mut self, ordered: &[Id], selected: Option<&Id>) -> gpui::ScrollHandle {
        let target = selected.and_then(|id| {
            ordered
                .iter()
                .position(|item| item == id)
                .map(|index| (id.clone(), index))
        });
        if target != self.visible {
            if let Some((_, index)) = &target {
                self.scroll.scroll_to_item(*index);
            }
            self.visible = target;
        }
        self.scroll.clone()
    }

    /// Route pointer and keyboard selection through the same pane action.
    pub fn activate(
        &self,
        tab: Stateful<Div>,
        id: Id,
        ordered: &[Id],
        cx: &App,
        select: impl Fn(&Id, &mut Window, &mut App) + 'static,
    ) -> Stateful<Div> {
        let selected = self.visible.as_ref().filter(|(current, _)| current == &id);
        let select = Rc::new(select);
        let click = select.clone();
        // A single focus handle follows the selected tab even after the pane reorders its children.
        let focus = self
            .focus
            .get_or_init(|| cx.focus_handle().tab_index(0).tab_stop(true));
        let click_focus = focus.clone();
        let tab = tab.on_click(move |_, window, cx| {
            click_focus.focus(window);
            click(&id, window, cx);
        });
        let Some((_, index)) = selected else {
            return tab;
        };
        let index = *index;
        let order = ordered.to_vec();
        let scroll = self.scroll.clone();
        let previous_width = scroll.bounds().size.width;
        tab.track_focus(focus)
            .child(
                gpui::canvas(
                    move |_, window, cx| {
                        // GPUI resolves scroll_to_item before recording the new strip bounds.
                        // Recheck on resize only, leaving manual scrolling alone between resizes.
                        let strip = scroll.bounds();
                        if strip.size.width == previous_width {
                            return;
                        }
                        if let Some(item) = scroll.bounds_for_item(index) {
                            let offset = scroll.offset().x;
                            if item.left() + offset < strip.left()
                                || item.right() + offset > strip.right()
                            {
                                scroll.scroll_to_item(index);
                                let owner = window.current_view();
                                cx.defer(move |cx| cx.notify(owner));
                            }
                        }
                    },
                    |_, _, _, _| {},
                )
                .absolute()
                .inset_0(),
            )
            .on_key_down(move |event, window, cx| {
                let count = order.len();
                if count == 0 || event.keystroke.modifiers.number_of_modifiers() != 0 {
                    return;
                }
                let next = match event.keystroke.key.as_str() {
                    "left" => (index + count - 1) % count,
                    "right" => (index + 1) % count,
                    "home" => 0,
                    "end" => count - 1,
                    _ => return,
                };
                cx.stop_propagation();
                select(&order[next], window, cx);
            })
    }

    /// Whether this tab is protected from group closing.
    pub fn pinned(&self, id: &Id) -> bool {
        self.pins.contains(id)
    }

    /// Apply a pin command after checking that the tab still exists.
    pub fn set_pinned(&mut self, id: Id, pinned: bool) {
        if pinned {
            self.pins.insert(id);
        } else {
            self.pins.remove(&id);
        }
    }

    /// Mark pinned tabs consistently in the strip and tooltip.
    pub fn label(&self, id: &Id, title: &str) -> String {
        if self.pinned(id) {
            format!("• {title}")
        } else {
            title.to_owned()
        }
    }

    /// Add the tab context menu without intercepting primary clicks on the tab or its controls.
    pub fn menu(
        &self,
        id: impl Into<ElementId>,
        trigger: impl IntoElement,
        target: Id,
        ordered: &[Id],
        on_command: impl Fn(&TabCommand<Id>, &mut Window, &mut App) + 'static,
    ) -> Menu {
        let pinned = self.pinned(&target);
        let on_command = Rc::new(on_command);
        let dispatch = |command| {
            let on_command = on_command.clone();
            let focus = self.focus.get().cloned();
            move |_: &gpui::ClickEvent, window: &mut Window, cx: &mut App| {
                if matches!(&command, TabCommand::Close(_))
                    && let Some(focus) = &focus
                {
                    focus.focus(window);
                }
                on_command(&command, window, cx)
            }
        };
        let mut panel = menu(id, trigger).context().item(
            menu_item(if pinned {
                tt("common.tabs.unpin")
            } else {
                tt("common.tabs.pin")
            })
            .icon("pin")
            .on_click(dispatch(TabCommand::Pin(target.clone(), !pinned))),
        );
        if self.duplicate {
            panel = panel.item(
                menu_item(tt("common.tabs.duplicate"))
                    .icon("copy")
                    .on_click(dispatch(TabCommand::Duplicate(target.clone()))),
            );
        }
        panel = panel.separator().item(
            menu_item(tt("common.tabs.close"))
                .icon("close")
                .danger()
                .on_click(dispatch(TabCommand::Close(vec![target.clone()]))),
        );
        let Some(index) = ordered.iter().position(|id| *id == target) else {
            return panel.disabled(true);
        };
        for (label, candidates) in [
            (tt("common.tabs.closeOthers"), ordered),
            (tt("common.tabs.closeRight"), &ordered[index + 1..]),
        ] {
            let targets: Vec<_> = candidates
                .iter()
                .filter(|id| **id != target && !self.pinned(id))
                .cloned()
                .collect();
            if !targets.is_empty() {
                panel = panel.item(
                    menu_item(label)
                        .icon("close")
                        .danger()
                        .confirm(format_tt("common.tabs.closeCount", &[&targets.len()]))
                        .on_click(dispatch(TabCommand::Close(targets))),
                );
            }
        }
        panel
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{Context, MouseButton, Render, TestAppContext, div, px};

    #[test]
    fn ordered_groups_keep_native_order_and_forget_removed_pins() {
        let mut tabs = TabMenu::default();
        tabs.set_pinned(4, true);
        tabs.set_pinned(2, true);
        assert_eq!(tabs.order(1..=4), [2, 4, 1, 3]);
        assert_eq!(tabs.label(&4, "A"), "• A");
        assert_eq!(tabs.order(1..4), [2, 1, 3]);
        assert_eq!(tabs.order(1..=4), [2, 1, 3, 4]);
    }

    #[gpui::test]
    fn narrowing_the_strip_reveals_selection_without_overriding_manual_scroll(
        cx: &mut TestAppContext,
    ) {
        struct Strip(TabMenu<usize>);
        impl Render for Strip {
            fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
                let order = self.0.order(0..3);
                let scroll = self.0.reveal(&order, Some(&2));
                let tabs = order.iter().map(|&index| {
                    let tab = super::super::tab(("tab", index), "Example", index == 2).w(px(120.));
                    self.0.activate(tab, index, &order, cx, |_, _, _| {})
                });
                crate::row()
                    .size_full()
                    .child(super::super::workspace_strip(
                        "tabs",
                        &scroll,
                        tabs,
                        "Add",
                        false,
                        |_, _, _| {},
                    ))
            }
        }
        let (view, cx) = cx.add_window_view(|_, _| Strip(TabMenu::default()));
        cx.simulate_resize(gpui::size(px(600.), px(44.)));
        cx.run_until_parked();
        let scroll = view.read_with(cx, |this, _| this.0.scroll.clone());
        assert_eq!(scroll.offset().x, px(0.));
        cx.simulate_resize(gpui::size(px(240.), px(44.)));
        cx.run_until_parked();
        let selected = scroll.bounds_for_item(2).unwrap();
        assert!(selected.right() > scroll.bounds().right());
        assert_eq!(
            selected.right() + scroll.offset().x,
            scroll.bounds().right()
        );

        scroll.set_offset(Default::default());
        view.update(cx, |_, cx| cx.notify());
        cx.run_until_parked();
        assert_eq!(scroll.offset().x, px(0.));
    }

    #[gpui::test]
    fn keyboard_focus_follows_selection_in_pinned_order(cx: &mut TestAppContext) {
        struct Strip {
            tabs: TabMenu<u32>,
            active: u32,
        }
        impl Render for Strip {
            fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
                let order = self.tabs.order(1..=3);
                self.tabs.reveal(&order, Some(&self.active));
                crate::row().size_full().children(order.iter().map(|&id| {
                    let tab =
                        super::super::tab(("tab", id as usize), id.to_string(), id == self.active)
                            .debug_selector(move || format!("tab-{id}"));
                    self.tabs.activate(
                        tab,
                        id,
                        &order,
                        cx,
                        cx.listener(|this, id, _, cx| {
                            this.active = *id;
                            cx.notify();
                        }),
                    )
                }))
            }
        }
        let (view, cx) = cx.add_window_view(|_, _| {
            let mut tabs = TabMenu::default();
            tabs.set_pinned(2, true);
            Strip { tabs, active: 1 }
        });
        cx.simulate_resize(gpui::size(px(600.), px(44.)));
        cx.run_until_parked();
        let point = cx.debug_bounds("tab-2").unwrap().center();
        cx.simulate_mouse_move(point, None, Default::default());
        cx.simulate_click(point, Default::default());
        cx.run_until_parked();
        view.read_with(cx, |this, _| assert_eq!(this.active, 2));
        for (key, expected) in [
            ("left", 3),
            ("right", 2),
            ("right", 1),
            ("end", 3),
            ("home", 2),
        ] {
            cx.simulate_keystrokes(key);
            cx.run_until_parked();
            view.read_with(cx, |this, _| assert_eq!(this.active, expected));
        }
    }

    #[derive(Default)]
    struct Example {
        tabs: TabMenu<u32>,
        commands: Vec<TabCommand<u32>>,
        selected: bool,
    }

    impl Render for Example {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let tabs = &mut self.tabs;
            tabs.set_pinned(2, true);
            let order = tabs.order(1..=4);
            tabs.reveal(&order, Some(&3));
            let trigger = div().id("tab").debug_selector(|| "tab".into()).child("Tab");
            let trigger = tabs.activate(
                trigger,
                3,
                &order,
                cx,
                cx.listener(|this, _, _, _| this.selected = true),
            );
            crate::column().child(tabs.menu(
                "menu",
                trigger,
                3,
                &order,
                cx.listener(|this, command: &TabCommand<_>, _, _| {
                    this.commands.push(command.clone())
                }),
            ))
        }
    }

    #[gpui::test]
    fn secondary_click_confirms_group_and_excludes_pinned_tabs(cx: &mut TestAppContext) {
        let (view, cx) = cx.add_window_view(|_, _| Example::default());
        cx.simulate_resize(gpui::size(px(500.), px(500.)));
        cx.run_until_parked();
        let point = cx.debug_bounds("tab").unwrap().center();
        cx.simulate_mouse_move(point, None, Default::default());
        cx.simulate_click(point, Default::default());
        cx.run_until_parked();
        assert!(cx.debug_bounds("menu-panel").is_none());
        cx.simulate_mouse_down(point, MouseButton::Right, Default::default());
        cx.simulate_mouse_up(point, MouseButton::Right, Default::default());
        cx.run_until_parked();
        assert!(cx.debug_bounds("menu-panel").is_some());
        cx.simulate_keystrokes("down down enter");
        cx.run_until_parked();
        view.read_with(cx, |view, _| {
            assert!(view.selected);
            assert!(view.commands.is_empty());
        });
        cx.simulate_keystrokes("enter");
        cx.run_until_parked();
        view.read_with(cx, |view, _| {
            assert_eq!(view.commands, [TabCommand::Close(vec![1, 4])])
        });
        view.update_in(cx, |this, window, _| {
            assert!(this.tabs.focus.get().unwrap().is_focused(window));
        });
        // GPUI retains old selector bounds. The dismissed item must no longer take clicks.
        let former_pin = cx.debug_bounds("menu-item-0").unwrap().center();
        cx.simulate_click(former_pin, Default::default());
        cx.run_until_parked();
        view.read_with(cx, |view, _| assert_eq!(view.commands.len(), 1));
    }
}
