#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::TestAppContext;
use harness_actions::{Command, Query};
use harness_ui::Theme;
use harness_wire::harness::agent::v1::{
    DeviceSettings, GetDeviceSettingsResponse, session_event::Event,
};
use replay::Replay;

fn read(app: &Replay) -> async_channel::Sender<Result<GetDeviceSettingsResponse, String>> {
    let Ok(Command::Query(Query::GetDeviceSettings(call))) = app.commands.try_recv() else {
        panic!("expected a device settings read")
    };
    call.reply
}

#[gpui::test]
fn device_events_refresh_the_closed_pane_and_cancel_obsolete_reads(cx: &mut TestAppContext) {
    let (app, cx) = Replay::configure(cx, |shell, cx| shell.with_preferences(|_| Ok(()), cx));
    let startup = read(&app);
    app.open(cx);
    app.history(cx);
    assert!(app.commands.is_empty());
    let changed = || Event::DeviceSettingsChanged(Default::default());
    app.first_event(changed(), cx);
    assert!(startup.is_closed());
    let latest = read(&app);
    latest
        .try_send(Ok(GetDeviceSettingsResponse {
            settings: Some(DeviceSettings {
                theme: "light".into(),
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
    assert_eq!(Theme::mode(), "light");
    app.finish(cx);
    assert!(app.commands.is_empty());
    app.first_event(changed(), cx);
    read(&app).try_send(Err("unavailable".into())).unwrap();
    cx.run_until_parked();
    assert_eq!(Theme::mode(), "light");
    Theme::set_mode("system");
}

#[gpui::test]
fn a_settings_link_opens_the_requested_section_without_starting_a_session(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.shell.update_in(cx, |shell, window, cx| {
        shell.open_link(
            harness_links::DeepLink::Settings {
                section: "memory".into(),
            },
            window,
            cx,
        );
    });
    cx.run_until_parked();
    assert!(cx.debug_bounds("pane-host").is_none());
    assert!(cx.debug_bounds("modal-dialog").is_some());
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Query(Query::GetUserPreferences(_)))
    ));
    assert!(app.commands.is_empty());
}
