use super::super::{BrowserState, Frame, PaneContext, open};
use super::{Browser, BrowserTab};
use gpui::{TestAppContext, WeakEntity};
use harness_actions::Service;
use harness_session::Session;
use harness_ui::pane::TabCommand;
use harness_wire::harness::agent::v1::{SessionInfo, SubscribeResponse};
use serde_json::{Value, json};
use std::sync::{Arc, RwLock};

#[gpui::test]
fn tab_commands_follow_live_ids_and_preserve_pinned_pages(cx: &mut TestAppContext) {
    cx.update(harness_input::init);
    let cx = cx.add_empty_window();
    let context = PaneContext {
        shell: WeakEntity::new_invalid(),
        service: Service::new(async_channel::bounded(1).0),
        session_id: "s".into(),
        session: None,
        section: None,
    };
    let pane = cx
        .update(|window, cx| open(context, window, cx))
        .downcast::<Browser>()
        .ok()
        .unwrap();
    let mut session = Session::new("s");
    session.apply(SubscribeResponse {
        session: Some(SessionInfo {
            id: "s".into(),
            ..Default::default()
        }),
        ..Default::default()
    });
    let (sender, commands) = async_channel::bounded(4);
    pane.update(cx, |browser, cx| {
        browser.ctx.session = Some(Arc::new(RwLock::new(session)));
        browser.input = Some(sender);
        browser.state = Some(BrowserState {
            tabs: ["a", "b", "c"]
                .map(|id| BrowserTab {
                    tab_id: id.into(),
                    url: format!("https://example.org/{id}"),
                    ..Default::default()
                })
                .into(),
            ..Default::default()
        });
        browser.tab_command(&TabCommand::Pin("c".into(), true), cx);
        browser.tab_command(&TabCommand::Duplicate("b".into()), cx);
        browser.tab_command(&TabCommand::Duplicate("missing".into()), cx);
        browser.tab_command(
            &TabCommand::Close(vec!["c".into(), "missing".into(), "a".into()]),
            cx,
        );
    });
    for expected in [
        json!({"type":"newTab","url":"https://example.org/b"}),
        json!({"type":"closeTab","tab":"a"}),
    ] {
        let Frame::Text(command) = commands.try_recv().unwrap() else {
            panic!("expected a browser command")
        };
        assert_eq!(serde_json::from_str::<Value>(&command).unwrap(), expected);
    }
    assert!(commands.is_empty());
}
