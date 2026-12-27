#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{TestAppContext, px, size};
use harness_shell::{Command, Shell};
use harness_ui::Theme;
use replay::{Replay, click};

#[gpui::test]
fn sign_out_needs_a_second_confirmation_after_dismissal(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    let trigger = cx.debug_bounds("account-trigger").unwrap();
    click(cx, "account-trigger");
    let panel = cx.debug_bounds("menu-panel").unwrap();
    assert!(panel.bottom() <= trigger.top());
    click(cx, "account-logout");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("escape");
    click(cx, "account-trigger");
    click(cx, "account-logout");
    assert!(app.commands.is_empty());
    click(cx, "account-logout");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Logout)));
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn account_settings_opens_the_settings_dialog_and_closes_the_menu(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    click(cx, "account-trigger");
    click(cx, "account-settings");
    assert!(cx.debug_bounds("modal-dialog").is_some());
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Query(harness_actions::Query::GetDeviceSettings(_)))
    ));
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    // A single click must reopen the menu. GPUI retains old debug bounds across frames.
    click(cx, "account-trigger");
    click(cx, "account-usage");
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Query(harness_actions::Query::GetMyAccess(_)))
    ));
}

#[gpui::test]
fn settings_shortcut_preserves_the_draft_and_does_not_create_a_split(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.simulate_keystrokes("h i");
    cx.simulate_keystrokes(if cfg!(target_os = "macos") {
        "cmd-,"
    } else {
        "ctrl-,"
    });
    cx.run_until_parked();
    let dialog = cx.debug_bounds("modal-dialog").expect("settings window");
    assert_eq!(dialog.size, size(px(920.), px(680.)));
    assert!(cx.debug_bounds("pane-host").is_none());
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Query(harness_actions::Query::GetDeviceSettings(_)))
    ));
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    cx.simulate_keystrokes("enter");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Create(_))));
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn compact_settings_filters_by_keyword_and_clears_the_query_on_reopen(cx: &mut TestAppContext) {
    use harness_actions::Query;
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(600.), px(720.)));
    cx.simulate_keystrokes(if cfg!(target_os = "macos") {
        "cmd-,"
    } else {
        "ctrl-,"
    });
    cx.run_until_parked();
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Query(Query::GetDeviceSettings(_)))
    ));
    let compact = cx.debug_bounds("settings-compact").unwrap();
    let trigger = cx.debug_bounds("menu-trigger-settings-sections").unwrap();
    assert_eq!(trigger.size, size(compact.size.width - px(24.), px(32.)));
    click(cx, "menu-trigger-settings-sections");
    let panel = cx.debug_bounds("menu-panel").unwrap();
    assert_eq!(panel.size.width, trigger.size.width);
    cx.simulate_input("zzzz");
    cx.run_until_parked();
    cx.simulate_keystrokes("enter escape");
    cx.run_until_parked();
    assert!(app.commands.is_empty());
    // GPUI dispatches keyboard clicks to the restored trigger on release.
    cx.simulate_keystrokes("enter");
    cx.simulate_event(gpui::KeyUpEvent {
        keystroke: gpui::Keystroke::parse("enter").unwrap(),
    });
    cx.run_until_parked();
    assert_eq!(cx.debug_bounds("menu-panel").unwrap().size, panel.size);
    cx.simulate_input("statistics");
    cx.run_until_parked();
    assert!(cx.debug_bounds("menu-panel").unwrap().size.height < panel.size.height);
    cx.simulate_keystrokes("enter");
    cx.run_until_parked();
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Query(Query::GetMyAccess(_)))
    ));
    assert!(cx.debug_bounds("pane-host").is_none());
}

#[gpui::test]
fn settings_columns_keep_the_legacy_geometry_and_route_inside_the_dialog(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    click(cx, "account-trigger");
    click(cx, "account-settings");
    let dialog = cx.debug_bounds("modal-dialog").unwrap();
    let nav = cx.debug_bounds("settings-navigation").unwrap();
    let content = cx.debug_bounds("settings-content").unwrap();
    assert_eq!(nav.size.width, px(200.));
    assert_eq!(nav.left(), dialog.left() + px(1.));
    assert_eq!(content.left(), nav.right());
    assert_eq!(content.right(), dialog.right() - px(1.));
    let entry = cx.debug_bounds("settings-section-sessions").unwrap();
    assert_eq!(entry.size, size(px(175.), px(28.)));
    assert_eq!(entry.left(), nav.left() + px(12.));
    assert_eq!(entry.right(), nav.right() - px(13.));
    click(cx, "settings-section-sessions");
    assert!(
        std::iter::from_fn(|| app.commands.try_recv().ok()).any(|cmd| matches!(
            cmd,
            Command::Query(harness_actions::Query::GetUserPreferences(_))
        ))
    );
    assert_eq!(cx.debug_bounds("modal-dialog"), Some(dialog));
    assert!(cx.debug_bounds("pane-host").is_none());
    cx.simulate_resize(size(px(768.), px(720.)));
    cx.run_until_parked();
    assert_eq!(
        cx.debug_bounds("settings-content").unwrap().left(),
        cx.debug_bounds("modal-dialog").unwrap().left() + px(201.)
    );
    cx.simulate_resize(size(px(767.), px(720.)));
    cx.run_until_parked();
    let compact = cx.debug_bounds("settings-compact").unwrap();
    let content = cx.debug_bounds("settings-content").unwrap();
    assert_eq!(compact.bottom(), content.top());
    assert_eq!(compact.size.width, content.size.width);
}

#[gpui::test]
fn settings_reveals_saved_palettes_in_independent_horizontal_rows(cx: &mut TestAppContext) {
    let light = Theme::palette("light");
    let dark = Theme::palette("dark");
    cx.update(|cx| {
        Shell::install_palettes(
            "xlsft-light",
            "colorblind-blue-yellow-dark",
            |_, _| Ok(()),
            cx,
        )
    });
    let (_app, cx) = Replay::start(cx);
    let mode = Theme::mode();
    for width in [1440., 600.] {
        cx.simulate_resize(size(px(width), px(900.)));
        cx.run_until_parked();
        cx.simulate_keystrokes(if cfg!(target_os = "macos") {
            "cmd-,"
        } else {
            "ctrl-,"
        });
        cx.run_until_parked();
        let strip = cx.debug_bounds("palette-strip-light").unwrap();
        let first = cx.debug_bounds("palette-xlsft-light").unwrap();
        let second = cx.debug_bounds("palette-macos-light").unwrap();
        let last = cx
            .debug_bounds("palette-colorblind-blue-yellow-light")
            .unwrap();
        assert_eq!(first.size, size(px(180.), px(126.)));
        assert_eq!(first.left(), strip.left());
        assert_eq!(second.left(), first.right() + px(10.));
        assert_eq!(last.top(), first.top());
        assert!(last.right() > strip.right());
        let dark_strip = cx.debug_bounds("palette-strip-dark").unwrap();
        let selected = cx
            .debug_bounds("palette-colorblind-blue-yellow-dark")
            .unwrap();
        assert!(selected.left() >= dark_strip.left());
        assert!(selected.right() <= dark_strip.right());
        assert!(dark_strip.top() > strip.bottom());
        if width == 1440. {
            click(cx, "palette-macos-light");
        }
        assert_eq!(Theme::palette("light"), "macos-light");
        assert_eq!(Theme::palette("dark"), "colorblind-blue-yellow-dark");
        assert_eq!(Theme::mode(), mode);
        cx.simulate_keystrokes("escape");
        cx.run_until_parked();
    }
    cx.update(|_, cx| {
        Theme::set_palette("light", light, cx);
        Theme::set_palette("dark", dark, cx);
    });
}

#[gpui::test]
fn appearance_menu_changes_mode_inside_settings(cx: &mut TestAppContext) {
    use harness_actions::Query;
    use harness_wire::harness::agent::v1::{
        DeviceSettings, GetDeviceSettingsResponse, UpdateDeviceSettingsResponse,
    };

    let previous = Theme::mode();
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    click(cx, "account-trigger");
    click(cx, "account-settings");
    let Ok(Command::Query(Query::GetDeviceSettings(read))) = app.commands.try_recv() else {
        panic!("expected settings to load")
    };
    read.reply
        .try_send(Ok(GetDeviceSettingsResponse {
            settings: Some(DeviceSettings {
                theme: "light".into(),
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
    let mode = cx.debug_bounds("menu-trigger-appearance-mode").unwrap();
    assert_eq!(mode.size, size(px(200.), px(32.)));
    click(cx, "menu-trigger-appearance-mode");
    let panel = cx.debug_bounds("menu-panel").unwrap();
    assert_eq!(panel.size.width, px(220.));
    assert_eq!(panel.left(), mode.left());
    click(cx, "menu-item-2");
    let Ok(Command::Query(Query::UpdateDeviceSettings(write))) = app.commands.try_recv() else {
        panic!("expected a theme change")
    };
    assert_eq!(write.request.theme.as_deref(), Some("dark"));
    assert_eq!(Theme::mode(), "dark");
    write
        .reply
        .try_send(Ok(UpdateDeviceSettingsResponse {
            settings: Some(DeviceSettings {
                theme: "dark".into(),
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
    assert_eq!(Theme::mode(), "dark");
    click(cx, "menu-trigger-appearance-mode");
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    click(cx, "settings-section-sessions");
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Query(Query::GetUserPreferences(_)))
    ));
    Theme::set_mode(previous);
}

#[gpui::test]
fn another_identity_on_the_same_server_still_requests_device_login(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.accounts(false, cx);
    click(cx, "server-trigger");
    click(cx, "account-open-server");
    assert_eq!(cx.opened_url().as_deref(), Some("https://team.test/base"));
    click(cx, "server-trigger");
    click(cx, "menu-item-4");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::SwitchAccount(target)) if target=="https://team.test/base")
    );
}

#[gpui::test]
fn managed_server_has_no_switch_action(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.accounts(true, cx);
    click(cx, "server-trigger");
    assert!(cx.debug_bounds("account-open-server").is_some());
    assert!(cx.debug_bounds("menu-item-4").is_none());
    assert!(cx.debug_bounds("menu-footer").is_none());
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn custom_server_clears_on_reopen_and_submits_without_opening_the_active_server(
    cx: &mut TestAppContext,
) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.accounts(false, cx);
    click(cx, "server-trigger");
    click(cx, "menu-footer");
    cx.simulate_keystrokes("o l d escape");
    cx.run_until_parked();
    click(cx, "server-trigger");
    click(cx, "menu-footer");
    cx.simulate_keystrokes("t e a m enter");
    cx.run_until_parked();
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::SwitchAccount(target)) if target=="team")
    );
    assert!(app.commands.is_empty());
    assert!(cx.opened_url().is_none());
}
