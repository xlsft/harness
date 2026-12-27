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
fn inbox_cards_fill_the_list_and_keep_their_gap_after_resize(cx: &mut TestAppContext) {
    use super::pages::Pages;
    use gpui::{ListAlignment, ListState, WeakEntity, px, size};

    cx.update(harness_input::init);
    let (commands, _requests) = async_channel::bounded(1);
    let mut pages = Pages::default();
    pages.add(
        InboxGroup::Finished,
        ListInboxResponse {
            items: [
                ("short", "Done"),
                (
                    "long",
                    "A longer session title covering several lines in a narrow pane",
                ),
            ]
            .map(|(id, title)| InboxItem {
                session_id: id.into(),
                title: title.into(),
                group: InboxGroup::Finished as i32,
                ..Default::default()
            })
            .into(),
            ..Default::default()
        },
    );
    let (_, cx) = cx.add_window_view(|_, _| Inbox {
        ctx: PaneContext {
            shell: WeakEntity::new_invalid(),
            session_id: String::new(),
            session: None,
            section: None,
            service: Service::new(commands),
        },
        list: ListState::new(pages.len(None), ListAlignment::Top, px(0.)),
        pages,
        live: Default::default(),
        read: Default::default(),
        writes: Default::default(),
        filter: None,
        expanded: Default::default(),
    });

    for width in [900., 320., 1440.] {
        cx.simulate_resize(size(px(width), px(900.)));
        cx.run_until_parked();
        let short = cx.debug_bounds("inbox-card-short").unwrap();
        let long = cx.debug_bounds("inbox-card-long").unwrap();
        assert_eq!(short.left(), px(12.));
        assert_eq!(short.right(), px(width - 12.));
        assert_eq!(long.left(), short.left());
        assert_eq!(long.right(), short.right());
        assert_eq!(long.top() - short.bottom(), px(8.));
    }
}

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
