use harness_actions::{Command, Query, StreamQuery};
use harness_wire::harness::agent::v1::ConnectCloudInstanceResponse;

use super::*;
use std::{
    pin::Pin,
    task::{Poll, Waker},
};

fn poll<F: Future>(operation: &mut Pin<Box<F>>) -> Poll<F::Output> {
    operation
        .as_mut()
        .poll(&mut std::task::Context::from_waker(Waker::noop()))
}
#[test]
fn only_verified_keys_skip_review_and_only_displayed_fingerprints_can_be_trusted() {
    let mut check = CheckSshHostKeyResponse {
        status: SshHostKeyStatus::Unknown.into(),
        fingerprints: vec!["SHA256:example".into()],
        fingerprint: "SHA256:other".into(),
        ..Default::default()
    };
    assert!(matches!(review(check.clone()), Some(Phase::Failed(_))));
    check.fingerprint = check.fingerprints[0].clone();
    assert!(matches!(review(check.clone()), Some(Phase::Trust(_))));
    check.status = SshHostKeyStatus::Changed.into();
    assert!(matches!(review(check.clone()), Some(Phase::Changed)));
    check.status = SshHostKeyStatus::Verified.into();
    assert!(review(check).is_none());
}

#[test]
fn changed_keys_stop_before_the_tunnel_and_forgetting_always_rechecks() {
    let (sender, commands) = async_channel::bounded(3);
    let service = Service::new(sender);
    let mut operation = Box::pin(run(
        &service,
        "demo",
        Proceed::Verify { forget: true },
        |_| panic!(),
    ));
    assert!(poll(&mut operation).is_pending());
    let Command::Query(Query::ForgetSshHostKey(call)) = commands.try_recv().unwrap() else {
        panic!()
    };
    assert_eq!(call.request.id, "demo");
    call.reply.try_send(Ok(Default::default())).unwrap();
    assert!(poll(&mut operation).is_pending());
    let Command::Query(Query::CheckSshHostKey(call)) = commands.try_recv().unwrap() else {
        panic!()
    };
    call.reply
        .try_send(Ok(CheckSshHostKeyResponse {
            status: SshHostKeyStatus::Changed.into(),
            ..Default::default()
        }))
        .unwrap();
    assert!(matches!(
        poll(&mut operation),
        Poll::Ready(Ok(Some(Phase::Changed)))
    ));
    assert!(commands.is_empty());
}

#[test]
fn cloud_selection_requires_a_matching_ready_message_and_clean_stream_end() {
    for (host, success) in [("cloud:demo", true), ("cloud:other", false), ("", false)] {
        let (sender, commands) = async_channel::bounded(3);
        let service = Service::new(sender);
        let mut operation = Box::pin(run(
            &service,
            "cloud:demo",
            Proceed::Cloud("demo".into()),
            |_| {},
        ));
        assert!(poll(&mut operation).is_pending());
        let Command::Stream(StreamQuery::ConnectCloudInstance(call)) = commands.try_recv().unwrap()
        else {
            panic!()
        };
        assert_eq!(call.request.instance_id, "demo");
        assert!(call.request.origin.is_empty());
        if !host.is_empty() {
            call.reply
                .try_send(Ok(Some(ConnectCloudInstanceResponse {
                    stage: "ready".into(),
                    connection: Some(SshConnection {
                        host_id: host.into(),
                        ..Default::default()
                    }),
                    ..Default::default()
                })))
                .unwrap();
        }
        call.reply.try_send(Ok(None)).unwrap();
        assert_eq!(
            matches!(poll(&mut operation), Poll::Ready(Ok(None))),
            success
        );
    }
}

#[test]
fn cancelling_device_login_closes_the_stream_before_switching() {
    let (sender, commands) = async_channel::bounded(3);
    let service = Service::new(sender);
    let mut operation = Box::pin(run(
        &service,
        "demo",
        Proceed::Trust(TrustSshHostKeyRequest {
            id: "demo".into(),
            fingerprint: "verified-by-user".into(),
        }),
        |stage| assert!(matches!(stage, Phase::Progress(_, Some(_)))),
    ));
    assert!(poll(&mut operation).is_pending());
    let Command::Query(Query::TrustSshHostKey(call)) = commands.try_recv().unwrap() else {
        panic!()
    };
    assert_eq!(call.request.fingerprint, "verified-by-user");
    call.reply.try_send(Ok(Default::default())).unwrap();
    assert!(poll(&mut operation).is_pending());
    let Command::Stream(StreamQuery::ConnectSshHost(call)) = commands.try_recv().unwrap() else {
        panic!()
    };
    assert_eq!(call.request.id, "demo");
    assert!(call.request.origin.is_empty());
    call.reply
        .try_send(Ok(Some(ConnectSshHostResponse {
            stage: "sign_in".into(),
            user_code: "sample".into(),
            ..Default::default()
        })))
        .unwrap();
    assert!(poll(&mut operation).is_pending());
    drop(operation);
    assert!(call.reply.is_closed());
    assert!(commands.is_empty());
}
