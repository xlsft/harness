use std::sync::Arc;

use super::{Inbox, PaneContext, open};
use crate::Shell;
use gpui::TestAppContext;
use harness_actions::{Command, Query, Service, StreamQuery};
use harness_wire::harness::agent::v1::{
    InboxChange, InboxGroup, InboxItem, ListInboxResponse, WatchInboxResponse,
    watch_inbox_response::Event,
};
use harness_workspace::Registry;

#[gpui::test]
fn a_change_during_the_initial_read_wins_and_dropping_the_pane_closes_the_stream(
    cx: &mut TestAppContext,
) {
    cx.update(harness_input::init);
    let (commands, requests) = async_channel::bounded(8);
    let service = Service::new(commands.clone());
    let (_events, updates) = async_channel::bounded(1);
    let (shell, cx) = cx.add_window_view(|window, cx| {
        Shell::new(
            commands,
            updates,
            Arc::new(Registry::default()),
            window,
            cx,
            |_, _| unreachable!(),
        )
    });
    let context = PaneContext {
        shell: shell.downgrade(),
        session_id: String::new(),
        session: None,
        section: None,
        service,
    };
    let inbox = cx
        .update(|window, cx| open(context, window, cx))
        .downcast::<Inbox>()
        .ok()
        .unwrap();
    cx.run_until_parked();

    let mut first = None;
    let mut watch = None;
    for _ in 0..2 {
        match requests.try_recv().unwrap() {
            Command::Query(Query::ListInbox(call)) => first = Some(call),
            Command::Stream(StreamQuery::WatchInbox(call)) => watch = Some(call),
            _ => panic!("expected an inbox request"),
        }
    }
    let watch = watch.unwrap();
    let item = |group: InboxGroup| InboxItem {
        session_id: "session".into(),
        group: group as i32,
        ..Default::default()
    };
    watch
        .reply
        .try_send(Ok(Some(WatchInboxResponse {
            event: Some(Event::Change(Box::new(InboxChange {
                item: Some(item(InboxGroup::Running)),
                ..Default::default()
            }))),
            ..Default::default()
        })))
        .unwrap();
    cx.run_until_parked();
    first
        .unwrap()
        .reply
        .try_send(Ok(ListInboxResponse {
            items: vec![item(InboxGroup::NeedsInput)],
            ..Default::default()
        }))
        .unwrap();
    for _ in 1..super::pages::GROUPS.len() {
        cx.run_until_parked();
        let Command::Query(Query::ListInbox(call)) = requests.try_recv().unwrap() else {
            panic!()
        };
        call.reply
            .try_send(Ok(ListInboxResponse::default()))
            .unwrap();
    }
    cx.run_until_parked();
    cx.update(|_, cx| {
        let pages = &inbox.read(cx).pages;
        assert_eq!(pages.len(None), 2);
        assert_eq!(pages.row(None, 1).unwrap().0, InboxGroup::Running);
    });
    assert!(!watch.reply.is_closed());
    drop(inbox);
    cx.update(|_, _| {});
    cx.run_until_parked();
    assert!(watch.reply.is_closed());
}
