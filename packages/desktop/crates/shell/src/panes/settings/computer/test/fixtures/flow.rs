use super::{Action, Computer, PaneContext};
use gpui::{AppContext, Entity, TestAppContext, WeakEntity};
use harness_actions::{Command, Query, Service};
use harness_wire::harness::agent::v1::{
    ComputerUseProfile, ComputerUseStatus, GetComputerUseStatusResponse, GetRealChromeResponse,
    RevokeBrowserSiteResponse, SetComputerUseEnabledRequest, SetComputerUseEnabledResponse,
};

fn fixture(cx: &mut TestAppContext) -> (Entity<Computer>, async_channel::Receiver<Command>) {
    let (commands, requests) = async_channel::bounded(8);
    let ctx = PaneContext {
        service: Service::new(commands),
        session_id: String::new(),
        session: None,
        section: None,
        shell: WeakEntity::new_invalid(),
    };
    (cx.new(|_| Computer::new(ctx)), requests)
}

#[gpui::test]
fn focus_refresh_waits_for_the_write_and_custom_mode_owns_the_app_list(cx: &mut TestAppContext) {
    let (panel, requests) = fixture(cx);
    panel.update(cx, |this, cx| {
        this.request(
            Action::Enable(SetComputerUseEnabledRequest { enabled: true }),
            cx,
        );
        this.load(cx);
        this.load(cx);
    });
    cx.run_until_parked();
    let Command::Query(Query::SetComputerUseEnabled(write)) = requests.try_recv().unwrap() else {
        panic!("expected enable")
    };
    assert!(write.request.enabled);
    assert!(requests.is_empty());
    let mut status = ComputerUseStatus {
        enabled: true,
        supported: true,
        active_profile_id: "strict".into(),
        ..Default::default()
    };
    write
        .reply
        .try_send(Ok(SetComputerUseEnabledResponse {
            status: Some(status.clone()),
        }))
        .unwrap();
    cx.run_until_parked();
    let Command::Query(Query::GetComputerUseStatus(read)) = requests.try_recv().unwrap() else {
        panic!("expected a single refresh")
    };
    assert!(requests.is_empty());
    status.active_profile_id = "custom".into();
    status.profiles.push(ComputerUseProfile {
        id: "custom".into(),
        ..Default::default()
    });
    read.reply
        .try_send(Ok(GetComputerUseStatusResponse {
            status: Some(status),
        }))
        .unwrap();
    cx.run_until_parked();
    let Command::Query(Query::ListComputerUseApps(apps)) = requests.try_recv().unwrap() else {
        panic!("expected installed apps")
    };
    drop(panel);
    cx.update(|_| {});
    cx.run_until_parked();
    assert!(apps.reply.is_closed());
}

#[gpui::test]
fn chrome_revocation_uses_the_complete_returned_allowlist(cx: &mut TestAppContext) {
    let (panel, requests) = fixture(cx);
    panel.update(cx, |this, cx| this.load_chrome(None, cx));
    cx.run_until_parked();
    let Command::Query(Query::GetRealChrome(read)) = requests.try_recv().unwrap() else {
        panic!("expected site list")
    };
    assert!(read.request.session_id.is_empty());
    read.reply
        .try_send(Ok(GetRealChromeResponse {
            available: true,
            allowed_sites: vec!["example.org".into()],
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
    panel.update(cx, |this, cx| {
        this.load_chrome(Some("example.org".into()), cx);
        this.load_chrome(Some("example.org".into()), cx);
    });
    cx.run_until_parked();
    let Command::Query(Query::RevokeBrowserSite(revoke)) = requests.try_recv().unwrap() else {
        panic!("expected revocation")
    };
    assert_eq!(revoke.request.site, "example.org");
    assert!(requests.is_empty());
    revoke
        .reply
        .try_send(Ok(RevokeBrowserSiteResponse {
            allowed_sites: vec!["new.example.org".into()],
        }))
        .unwrap();
    cx.run_until_parked();
    panel.read_with(cx, |this, _| {
        let snapshot = this.chrome.data().unwrap();
        assert!(snapshot.available);
        assert_eq!(snapshot.allowed_sites, ["new.example.org"]);
    });
}
