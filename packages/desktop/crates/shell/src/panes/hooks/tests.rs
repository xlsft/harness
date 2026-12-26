use super::*;
use gpui::TestAppContext;

#[test]
fn toggle_only_patches_hooks_including_explicit_false() {
    assert_eq!(
        toggle_request(true),
        UpdateUserPreferencesRequest {
            hooks_enabled: Some(false),
            ..Default::default()
        }
    );
    assert_eq!(toggle_request(false).hooks_enabled, Some(true));
}

#[test]
fn trust_requires_current_eligible_content() {
    let mut list = ListHooksResponse::default();
    list.hooks.push(ConfiguredHook {
        trust_hash: "original".into(),
        status: Status::NeedsDeviceTrust.into(),
        ..Default::default()
    });
    assert!(eligible(&list, "original"));
    assert!(!eligible(&list, "changed"));
    for status in [
        Status::NeedsWorkspaceTrust,
        Status::Active,
        Status::BlockedByPolicy,
        Status::Disabled,
        Status::Unsupported,
        Status::Unspecified,
    ] {
        list.hooks[0].set_status(status);
        assert!(!eligible(&list, "original"));
    }
    list.hooks[0].set_status(Status::NeedsDeviceTrust);
    list.hooks[0].trust_hash.clear();
    assert!(!eligible(&list, ""));
}

#[test]
fn confirmation_is_one_shot_and_bound_to_reviewed_hash() {
    let mut review = Some("reviewed".into());
    assert_eq!(confirmed(&mut review, "other"), None);
    assert_eq!(
        confirmed(&mut review, "reviewed"),
        Some(SetHooksTrustRequest {
            hash: "reviewed".into(),
            trusted: true
        })
    );
    assert_eq!(confirmed(&mut review, "reviewed"), None);
}

#[gpui::test]
fn review_is_read_only_and_failed_reload_never_repeats_trust(cx: &mut TestAppContext) {
    use harness_actions::{Command, Query};
    let (sender, receiver) = async_channel::bounded(4);
    let pane = cx.new(|cx| {
        let mut hooks = Hooks::new(
            Service::new(sender),
            ListHooksRequest {
                session_id: "session".into(),
                ..Default::default()
            },
        );
        hooks.refresh(cx);
        hooks
    });
    cx.run_until_parked();
    let Command::Query(Query::ListHooks(list)) = receiver.try_recv().unwrap() else {
        panic!("expected hook list");
    };
    assert_eq!(list.request.session_id, "session");
    list.reply
        .try_send(Ok(ListHooksResponse {
            hooks: vec![
                ConfiguredHook {
                    status: Status::NeedsDeviceTrust.into(),
                    trust_hash: "content".into(),
                    ..Default::default()
                };
                2
            ],
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
    pane.update(cx, |hooks, cx| hooks.review("content", cx));
    cx.run_until_parked();
    assert!(receiver.is_empty());
    pane.update(cx, |hooks, cx| {
        hooks.confirm("content", cx);
        assert!(!hooks.available("content"));
        hooks.confirm("content", cx);
    });
    cx.run_until_parked();
    let Command::Query(Query::SetHooksTrust(trust)) = receiver.try_recv().unwrap() else {
        panic!("expected trust");
    };
    assert_eq!(
        trust.request,
        SetHooksTrustRequest {
            hash: "content".into(),
            trusted: true
        }
    );
    assert!(receiver.is_empty());
    trust.reply.try_send(Ok(SetHooksTrustResponse {})).unwrap();
    cx.run_until_parked();
    let Command::Query(Query::ListHooks(refresh)) = receiver.try_recv().unwrap() else {
        panic!("expected refresh");
    };
    refresh.reply.try_send(Err("offline".into())).unwrap();
    cx.run_until_parked();
    pane.update(cx, |hooks, cx| {
        assert!(!hooks.available("content"));
        hooks.refresh(cx);
    });
    cx.run_until_parked();
    assert!(matches!(
        receiver.try_recv(),
        Ok(Command::Query(Query::ListHooks(_)))
    ));
    assert!(receiver.is_empty());
}
