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
}
