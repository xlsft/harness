use super::*;
use gpui::{Focusable, WeakEntity};
use harness_actions::{Command, Query, Service};
use harness_wire::harness::agent::v1::CreateSideChatResponse;

pub(super) fn open_empty(
    cx: &mut gpui::TestAppContext,
) -> (
    Entity<SideChats>,
    async_channel::Receiver<Command>,
    &mut gpui::VisualTestContext,
) {
    cx.update(harness_input::init);
    let (sender, commands) = async_channel::bounded(8);
    let (pane, cx) = cx.add_window_view(|_, cx| {
        SideChats::new(
            PaneContext {
                shell: WeakEntity::new_invalid(),
                service: Service::new(sender),
                session_id: "session".into(),
                session: None,
                section: None,
            },
            cx,
        )
    });
    cx.run_until_parked();
    let Command::Query(Query::ListSideChats(list)) = commands.try_recv().unwrap() else {
        panic!("missing listing")
    };
    list.reply
        .try_send(Ok(ListSideChatsResponse::default()))
        .unwrap();
    cx.run_until_parked();
    (pane, commands, cx)
}

#[gpui::test]
fn selected_text_reuses_empty_chat_and_preserves_the_unsubmitted_draft(
    cx: &mut gpui::TestAppContext,
) {
    let (pane, commands, cx) = open_empty(cx);
    let tab = pane.read_with(cx, |pane, _| pane.tabs[0].0.clone());
    tab.update_in(cx, |chat, window, cx| {
        window.focus(&chat.input.as_ref().unwrap().read(cx).focus_handle(cx));
    });
    cx.simulate_keystrokes("h i");
    cx.update(|window, cx| append_quote(&pane.clone().into(), "  first\n second", window, cx));
    cx.run_until_parked();
    let Command::Query(Query::CreateSideChat(create)) = commands.try_recv().unwrap() else {
        panic!("missing creation")
    };
    create
        .reply
        .try_send(Ok(CreateSideChatResponse {
            side_chat: Some(SideChatInfo {
                side_chat_id: "chat".into(),
                title: "Title".into(),
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
    assert!(commands.is_empty());
    pane.read_with(cx, |pane, _| assert_eq!(pane.tabs.len(), 1));
    tab.update_in(cx, |chat, window, cx| {
        assert_eq!(chat.quote, "first second");
        assert_eq!(chat.text(cx), "hi");
        assert!(
            chat.input
                .as_ref()
                .unwrap()
                .read(cx)
                .focus_handle(cx)
                .is_focused(window)
        );
    });
}
