//! Application menus dispatch the same actions as the focused view's key bindings.

use crate::quit::Quit;
use gpui::{App, Menu, MenuItem, OsAction};
use harness_input::Edit;
use harness_locales::tt;

/// Install after registering shortcuts so AppKit can display their key equivalents.
pub(super) fn install(cx: &mut App) {
    cx.set_menus(menus());
    cx.observe_global::<harness_shell::LanguageChanged>(|cx| cx.set_menus(menus()))
        .detach();
}

fn menus() -> Vec<Menu> {
    vec![
        Menu {
            name: "Harness".into(),
            items: vec![MenuItem::action(tt("common.action.quit"), Quit)],
        },
        Menu {
            name: tt("app.menu.edit").into(),
            items: vec![
                MenuItem::os_action(tt("common.action.undo"), Edit::Undo, OsAction::Undo),
                MenuItem::os_action(tt("common.action.redo"), Edit::Redo, OsAction::Redo),
                MenuItem::separator(),
                MenuItem::os_action(tt("common.action.cut"), Edit::Cut, OsAction::Cut),
                MenuItem::os_action(tt("common.action.copy"), Edit::Copy, OsAction::Copy),
                MenuItem::os_action(tt("common.action.paste"), Edit::Paste, OsAction::Paste),
                MenuItem::os_action(
                    tt("common.action.selectAll"),
                    Edit::SelectAll,
                    OsAction::SelectAll,
                ),
            ],
        },
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_locales::set_locale;

    #[test]
    fn edit_menu_is_a_heading_in_the_selected_language() {
        assert!(set_locale("ru"));
        let russian = menus();
        assert!(set_locale("en"));
        assert_eq!(russian[1].name.as_ref(), "Правка");
        assert_eq!(menus()[1].name.as_ref(), "Edit");
    }
}
