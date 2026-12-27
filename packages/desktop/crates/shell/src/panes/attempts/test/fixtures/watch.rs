use super::{Comparison, PaneContext, group, open};
use gpui::{TestAppContext, WeakEntity};
use harness_actions::{Command, Query, Service, StreamQuery};
use harness_wire::harness::agent::v1::{
    KeepAttemptResponse, ListSessionsResponse, WatchAttemptGroupResponse,
};

#[gpui::test]
fn watcher_owns_selection_and_removal_requires_fresh_confirmation(cx: &mut TestAppContext) {
    let (commands, requests) = async_channel::bounded(8);
    let context = PaneContext {
        shell: WeakEntity::new_invalid(),
        service: Service::new(commands),
        session_id: "parent".into(),
        session: None,
        section: Some("atg_test".into()),
    };
    let (_, cx) = cx.add_window_view(|_, _| gpui::Empty);
    let pane = cx
        .update(|window, cx| open(context, window, cx))
        .downcast::<Comparison>()
        .ok()
        .unwrap();
    cx.run_until_parked();
    let Command::Stream(StreamQuery::WatchAttemptGroup(watch)) = requests.try_recv().unwrap()
    else {
        panic!("missing attempt watcher")
    };
    assert_eq!(watch.request.id, "atg_test");
    let mut data = group();
    data.id = watch.request.id.clone();
    let update = |data| {
        watch
            .reply
            .try_send(Ok(Some(WatchAttemptGroupResponse { group: Some(data) })))
            .unwrap()
    };
    update(data.clone());
    cx.run_until_parked();
    let Command::Query(Query::ListSessions(list)) = requests.try_recv().unwrap() else {
        panic!("missing session catalog request")
    };
    list.reply
        .try_send(Ok(ListSessionsResponse::default()))
        .unwrap();
    cx.run_until_parked();
    pane.update(cx, |pane, cx| {
        pane.mutate(Some(1), cx);
        pane.mutate(Some(2), cx);
    });
    cx.run_until_parked();
    let Command::Query(Query::KeepAttempt(keep)) = requests.try_recv().unwrap() else {
        panic!("missing keep request")
    };
    assert_eq!(keep.request.index, 1);
    assert_eq!(keep.request.group_id, data.id);
    assert!(requests.is_empty());
    data.kept_index = 1;
    data.attempts[0].kept = false;
    data.attempts[1].kept = true;
    update(data.clone());
    cx.run_until_parked();
    let Command::Query(Query::ListSessions(list)) = requests.try_recv().unwrap() else {
        panic!("missing refreshed catalog")
    };
    list.reply
        .try_send(Ok(ListSessionsResponse::default()))
        .unwrap();
    keep.reply
        .try_send(Ok(KeepAttemptResponse::default()))
        .unwrap();
    cx.run_until_parked();
    pane.update(cx, |pane, cx| {
        assert_eq!(pane.group.as_ref(), Some(&data));
        pane.mutate(None, cx);
        assert!(pane.confirm);
    });
    cx.run_until_parked();
    assert!(requests.is_empty());
    pane.update(cx, |pane, cx| pane.mutate(None, cx));
    cx.run_until_parked();
    let Command::Query(Query::DiscardAttempts(discard)) = requests.try_recv().unwrap() else {
        panic!("missing confirmed discard")
    };
    assert_eq!(discard.request.group_id, data.id);
    drop(pane);
    cx.update(|_, _| {});
    cx.run_until_parked();
    assert!(watch.reply.is_closed());
    assert!(discard.reply.is_closed());
}
