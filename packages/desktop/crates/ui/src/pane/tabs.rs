use std::{collections::HashSet, hash::Hash, rc::Rc};

use gpui::{App, ElementId, IntoElement, Window};
use harness_locales::{format_tt, tt};

use crate::{Menu, menu, menu_item};

/// Pane-local pinning state. The owner keeps its native tab order.
pub struct TabMenu<Id> {
    pins: HashSet<Id>,
    scroll: gpui::ScrollHandle,
    visible: Option<(Id, usize)>,
    duplicate: bool,
}

impl<Id> Default for TabMenu<Id> {
    fn default() -> Self {
        Self {
            pins: HashSet::new(),
            scroll: gpui::ScrollHandle::new(),
            visible: None,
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
            move |_: &gpui::ClickEvent, window: &mut Window, cx: &mut App| {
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
    use gpui::{Context, MouseButton, Render, TestAppContext, div, prelude::*, px};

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

    #[derive(Default)]
    struct Example {
        commands: Vec<TabCommand<u32>>,
        selected: bool,
    }

    impl Render for Example {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let mut tabs = TabMenu::default();
            tabs.set_pinned(2, true);
            let order = tabs.order(1..=4);
            let trigger = div()
                .id("tab")
                .debug_selector(|| "tab".into())
                .child("Tab")
                .on_click(cx.listener(|this, _, _, _| this.selected = true));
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
    }
}
