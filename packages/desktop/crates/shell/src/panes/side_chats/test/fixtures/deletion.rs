use super::*;
use harness_actions::{Command, Query};

#[gpui::test]
fn inactive_closures_preserve_selection_and_require_individual_confirmation(
    cx: &mut gpui::TestAppContext,
) {
    let (pane, commands, cx) = lifecycle::open_empty(cx);
    pane.update(cx, |this, cx| {
        for name in ["a", "b"] {
            this.add(
                Some(SideChatInfo {
                    title: name.into(),
                    side_chat_id: name.into(),
                    ..Default::default()
                }),
                String::new(),
                cx,
            );
        }
        this.select(0, cx);
        let ids = this.tabs[1..]
            .iter()
            .map(|(tab, _)| tab.entity_id())
            .collect();
        this.command(&pane::TabCommand::Close(ids), cx);
    });
    cx.run_until_parked();
    for name in ["a", "b"] {
        pane.update(cx, |this, cx| this.delete(cx));
        cx.run_until_parked();
        assert!(commands.is_empty());
        cx.simulate_keystrokes(name);
        pane.update(cx, |this, cx| this.delete(cx));
        cx.run_until_parked();
        let Command::Query(Query::DeleteSideChat(delete)) = commands.try_recv().unwrap() else {
            panic!("expected deletion")
        };
        assert_eq!(delete.request.side_chat_id, name);
        assert_eq!(delete.request.session_id, "session");
        delete
            .reply
            .try_send(Ok(DeleteSideChatResponse::default()))
            .unwrap();
        cx.run_until_parked();
        pane.read_with(cx, |this, _| assert_eq!(this.selected, 0));
    }
    pane.read_with(cx, |this, _| {
        assert!(this.closing.is_empty());
        assert_eq!(this.tabs.len(), 1);
    });
}
