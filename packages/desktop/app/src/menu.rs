//! Application menus dispatch the same actions as the focused view's key bindings.

use crate::quit::{CloseWindow, Quit};
use gpui::{
    Action, App, KeyBinding, Menu, MenuItem, OsAction, PromptLevel, SystemMenuType, Window, actions,
};
use harness_input::Edit;
use harness_locales::tt;

actions!(
    harness,
    [About, Hide, HideOthers, Minimize, Zoom, ToggleFullscreen]
);

/// Install after registering shortcuts so AppKit can display their key equivalents.
pub(super) fn install(cx: &mut App) {
    if cfg!(target_os = "macos") {
        cx.on_action(|_: &Hide, cx| cx.hide());
        cx.on_action(|_: &HideOthers, cx| cx.hide_other_apps());
        on_window::<Minimize>(cx, |window, _| window.minimize_window());
        on_window::<Zoom>(cx, |window, _| window.zoom_window());
        on_window::<ToggleFullscreen>(cx, |window, _| window.toggle_fullscreen());
        on_window::<About>(cx, about);
        cx.bind_keys([
            KeyBinding::new("cmd-h", Hide, None),
            KeyBinding::new("cmd-alt-h", HideOthers, None),
            KeyBinding::new("cmd-m", Minimize, None),
            KeyBinding::new("cmd-ctrl-f", ToggleFullscreen, None),
        ]);
    }
    cx.set_menus(menus());
    cx.observe_global::<harness_shell::LanguageChanged>(|cx| cx.set_menus(menus()))
        .detach();
}

fn on_window<A: Action>(cx: &mut App, perform: fn(&mut Window, &mut App)) {
    cx.on_action(move |_: &A, cx| {
        // Key dispatch borrows the target window until this update completes.
        if let Some(handle) = cx.active_window().or_else(|| cx.windows().first().copied()) {
            cx.defer(move |cx| {
                let _ = handle.update(cx, |_, window, cx| perform(window, cx));
            });
        }
    });
}

fn about(window: &mut Window, cx: &mut App) {
    window.activate_window();
    let title = format!("Harness {}", harness_runtime::DESKTOP_VERSION);
    drop(window.prompt(
        PromptLevel::Info,
        &title,
        Some(tt("about.description")),
        &[tt("common.action.dismiss")],
        cx,
    ));
}

fn menus() -> Vec<Menu> {
    if !cfg!(target_os = "macos") {
        return vec![
            Menu {
                name: "Harness".into(),
                items: vec![MenuItem::action(tt("common.action.quit"), Quit)],
            },
            edit(),
        ];
    }
    mac_menus()
}

fn mac_menus() -> Vec<Menu> {
    vec![
        Menu {
            name: "Harness".into(),
            items: vec![
                MenuItem::action(tt("app.menu.about"), About),
                MenuItem::separator(),
                MenuItem::os_submenu(tt("app.menu.services"), SystemMenuType::Services),
                MenuItem::separator(),
                MenuItem::action(tt("app.menu.hide"), Hide),
                MenuItem::action(tt("app.menu.hideOthers"), HideOthers),
                MenuItem::separator(),
                MenuItem::action(tt("app.menu.quit"), Quit),
            ],
        },
        Menu {
            name: tt("app.menu.file").into(),
            items: vec![MenuItem::action(tt("app.menu.close"), CloseWindow)],
        },
        edit(),
        Menu {
            name: tt("app.menu.view").into(),
            items: vec![MenuItem::action(
                tt("app.menu.fullscreen"),
                ToggleFullscreen,
            )],
        },
        Menu {
            name: tt("app.menu.window").into(),
            items: vec![
                MenuItem::action(tt("app.menu.minimize"), Minimize),
                MenuItem::action(tt("app.menu.zoom"), Zoom),
                MenuItem::separator(),
                MenuItem::action(tt("app.menu.close"), CloseWindow),
            ],
        },
        Menu {
            name: tt("app.menu.help").into(),
            items: vec![MenuItem::action(tt("app.menu.about"), About)],
        },
    ]
}

fn edit() -> Menu {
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
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_locales::set_locale;

    #[test]
    fn edit_menu_is_a_heading_in_the_selected_language() {
        assert!(set_locale("ru"));
        let russian = mac_menus();
        assert!(set_locale("en"));
        assert_eq!(russian[2].name.as_ref(), "Правка");
        assert_eq!(mac_menus()[2].name.as_ref(), "Edit");
    }

    #[test]
    fn both_close_items_share_an_action_distinct_from_quit() {
        let menus = mac_menus();
        let [app, file, _, view, window, _] = menus.as_slice() else {
            panic!("unexpected macOS menu structure")
        };
        assert!(matches!(app.items[2], MenuItem::SystemMenu(_)));
        assert!(
            matches!(app.items.last(), Some(MenuItem::Action { action, .. }) if action.as_any().is::<Quit>())
        );
        for menu in [file, window] {
            assert!(
                matches!(menu.items.last(), Some(MenuItem::Action { action, .. }) if action.as_any().is::<CloseWindow>())
            );
        }
        assert!(
            matches!(view.items.first(), Some(MenuItem::Action { action, .. }) if action.as_any().is::<ToggleFullscreen>())
        );
    }
}
