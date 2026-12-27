use super::*;
use gpui::TestAppContext;
use harness_actions::{Command, Query};
use harness_wire::harness::agent::v1::{GetDeviceSettingsResponse, UpdateDeviceSettingsResponse};

fn save_dark(device: &Entity<Device>, service: &Service, cx: &mut TestAppContext) {
    device.update(cx, |device, cx| {
        device.load(
            service,
            Some(UpdateDeviceSettingsRequest {
                theme: Some("dark".into()),
                ..Default::default()
            }),
            cx,
        );
    });
    cx.run_until_parked();
}

#[gpui::test]
fn closing_settings_keeps_the_write_and_coalesces_its_events(cx: &mut TestAppContext) {
    Theme::set_mode("system");
    let (commands, requests) = async_channel::bounded(4);
    let service = Service::new(commands);
    let pane = cx.update(Device::shared);
    save_dark(&pane, &service, cx);
    let Ok(Command::Query(Query::UpdateDeviceSettings(write))) = requests.try_recv() else {
        panic!("expected theme change");
    };
    pane.update(cx, |device, cx| {
        device.refresh(&service, cx);
        device.refresh(&service, cx);
    });
    drop(pane);
    cx.run_until_parked();
    assert!(requests.is_empty());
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

    let Ok(Command::Query(Query::GetDeviceSettings(read))) = requests.try_recv() else {
        panic!("expected a single device settings refresh");
    };
    read.reply
        .try_send(Ok(GetDeviceSettingsResponse {
            settings: Some(DeviceSettings::default()),
        }))
        .unwrap();
    cx.run_until_parked();
    assert!(requests.is_empty());
    assert_eq!(Theme::mode(), "dark");
    Theme::set_mode("system");
}

#[gpui::test]
fn disconnect_cancels_writes_even_when_a_pane_still_holds_the_device(cx: &mut TestAppContext) {
    let (commands, requests) = async_channel::bounded(1);
    let service = Service::new(commands);
    let pane = cx.update(Device::shared);
    save_dark(&pane, &service, cx);
    let Ok(Command::Query(Query::UpdateDeviceSettings(write))) = requests.try_recv() else {
        panic!("expected theme change");
    };
    cx.update(Device::disconnect);
    cx.run_until_parked();
    assert!(write.reply.is_closed());
    assert_ne!(pane.entity_id(), cx.update(Device::shared).entity_id());
    Theme::set_mode("system");
}

#[gpui::test]
fn an_empty_first_snapshot_seeds_only_the_mode_once(cx: &mut TestAppContext) {
    Theme::set_mode("light");
    let (commands, requests) = async_channel::bounded(2);
    let service = Service::new(commands);
    let device = cx.update(Device::shared);
    device.update(cx, |device, cx| device.refresh(&service, cx));
    cx.run_until_parked();
    let Ok(Command::Query(Query::GetDeviceSettings(read))) = requests.try_recv() else {
        panic!("expected initial settings read");
    };
    read.reply
        .try_send(Ok(GetDeviceSettingsResponse {
            settings: Some(DeviceSettings::default()),
        }))
        .unwrap();
    cx.run_until_parked();
    let Ok(Command::Query(Query::UpdateDeviceSettings(write))) = requests.try_recv() else {
        panic!("expected initial mode");
    };
    assert_eq!(
        write.request,
        UpdateDeviceSettingsRequest {
            theme: Some("light".into()),
            ..Default::default()
        }
    );
    write
        .reply
        .try_send(Ok(UpdateDeviceSettingsResponse {
            settings: Some(DeviceSettings::default()),
        }))
        .unwrap();
    cx.run_until_parked();
    assert!(requests.is_empty());
    assert_eq!(Theme::mode(), "light");
    Theme::set_mode("system");
}

#[gpui::test]
fn restored_mode_yields_to_the_device_and_failed_changes_roll_back(cx: &mut TestAppContext) {
    let (saved, values) = std::sync::mpsc::channel();
    cx.update(|cx| {
        Shell::install_appearance(
            "dark",
            "xlsft-light",
            "xlsft-dark",
            move |mode, light, dark| {
                saved
                    .send((mode.to_owned(), light.to_owned(), dark.to_owned()))
                    .unwrap();
                Ok(())
            },
            cx,
        );
    });
    assert_eq!(Theme::mode(), "dark");
    let (commands, requests) = async_channel::bounded(2);
    let service = Service::new(commands);
    let device = cx.update(Device::shared);
    device.update(cx, |device, cx| device.refresh(&service, cx));
    cx.run_until_parked();
    let Ok(Command::Query(Query::GetDeviceSettings(read))) = requests.try_recv() else {
        panic!("expected initial settings read");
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
    assert_eq!(Theme::mode(), "light");
    assert_eq!(
        values.try_recv().unwrap(),
        ("light".into(), "xlsft-light".into(), "xlsft-dark".into())
    );
    assert!(requests.is_empty());
    save_dark(&device, &service, cx);
    let Ok(Command::Query(Query::UpdateDeviceSettings(write))) = requests.try_recv() else {
        panic!("expected mode change");
    };
    assert_eq!(Theme::mode(), "dark");
    write.reply.try_send(Err("unavailable".into())).unwrap();
    cx.run_until_parked();
    assert_eq!(Theme::mode(), "light");
    assert_eq!(values.try_recv().unwrap().0, "dark");
    assert_eq!(values.try_recv().unwrap().0, "light");
    assert!(values.try_recv().is_err());
    Theme::set_mode("system");
}

#[gpui::test]
fn rapid_changes_survive_snapshot_and_intermediate_replies(cx: &mut TestAppContext) {
    Theme::set_mode("system");
    let (commands, requests) = async_channel::bounded(4);
    let service = Service::new(commands);
    let device = cx.update(Device::shared);
    device.update(cx, |device, cx| device.refresh(&service, cx));
    cx.run_until_parked();
    let Ok(Command::Query(Query::GetDeviceSettings(read))) = requests.try_recv() else {
        panic!("expected startup read");
    };
    save_dark(&device, &service, cx);
    assert_eq!(Theme::mode(), "dark");
    assert!(requests.is_empty());
    read.reply
        .try_send(Ok(GetDeviceSettingsResponse {
            settings: Some(DeviceSettings {
                theme: "light".into(),
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
    assert_eq!(Theme::mode(), "dark");
    let Ok(Command::Query(Query::UpdateDeviceSettings(first))) = requests.try_recv() else {
        panic!("expected first selection");
    };
    assert_eq!(first.request.theme.as_deref(), Some("dark"));
    device.update(cx, |device, cx| {
        device.refresh(&service, cx);
        for mode in ["system", "light"] {
            device.load(
                &service,
                Some(UpdateDeviceSettingsRequest {
                    theme: Some(mode.into()),
                    ..Default::default()
                }),
                cx,
            );
        }
    });
    assert_eq!(Theme::mode(), "light");
    assert!(requests.is_empty());
    first
        .reply
        .try_send(Ok(UpdateDeviceSettingsResponse {
            settings: Some(DeviceSettings {
                theme: "dark".into(),
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
    assert_eq!(Theme::mode(), "light");
    let Ok(Command::Query(Query::UpdateDeviceSettings(last))) = requests.try_recv() else {
        panic!("expected final selection");
    };
    assert_eq!(last.request.theme.as_deref(), Some("light"));
    last.reply.try_send(Err("denied".into())).unwrap();
    cx.run_until_parked();
    assert_eq!(Theme::mode(), "dark");
    let Ok(Command::Query(Query::GetDeviceSettings(refresh))) = requests.try_recv() else {
        panic!("expected one refresh for the deferred invalidation");
    };
    refresh
        .reply
        .try_send(Ok(GetDeviceSettingsResponse {
            settings: Some(DeviceSettings {
                theme: "light".into(),
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
    assert_eq!(Theme::mode(), "light");
    assert!(requests.is_empty());
    Theme::set_mode("system");
}
