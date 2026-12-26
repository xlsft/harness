//! Application menus dispatch the same actions as the focused view's key bindings.

use crate::quit::Quit;
use gpui::{App, Menu, MenuItem, OsAction};
use harness_input::Edit;
use harness_locales::tt;

/// Install after registering shortcuts so AppKit can display their key equivalents.
pub(super) fn install(cx: &App) {
    cx.set_menus(vec![
        Menu {
            name: "Harness".into(),
            items: vec![MenuItem::action(tt("Quit"), Quit)],
        },
        Menu {
            name: tt("Edit").into(),
            items: vec![
                MenuItem::os_action(tt("Undo"), Edit::Undo, OsAction::Undo),
                MenuItem::os_action(tt("Redo"), Edit::Redo, OsAction::Redo),
                MenuItem::separator(),
                MenuItem::os_action(tt("Cut"), Edit::Cut, OsAction::Cut),
                MenuItem::os_action(tt("Copy"), Edit::Copy, OsAction::Copy),
                MenuItem::os_action(tt("Paste"), Edit::Paste, OsAction::Paste),
                MenuItem::os_action(tt("Select All"), Edit::SelectAll, OsAction::SelectAll),
            ],
        },
    ]);
}
