#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::TestAppContext;
use harness_actions::{Command, Query};
use harness_shell::{AutoRead, playback};
use harness_wire::harness::{
    agent::v1::{AssistantMessage, TurnFinished, session_event::Event, turn_finished::Result},
    llm::v1::{ContentBlock, TextBlock, content_block::Block},
};

#[gpui::test]
fn new_answer_loads_once_and_disconnect_cancels_the_pending_read(cx: &mut TestAppContext) {
    let (app, cx) = replay::Replay::configure(cx, |shell, cx| {
        playback::install(|_| panic!("no audio should start"), cx);
        AutoRead::install(true, |_| Ok(()), cx);
        shell
    });
    let success = || {
        Event::TurnFinished(TurnFinished {
            result: Result::Success as i32,
            ..Default::default()
        })
    };
    app.open(cx);
    app.first_event(success(), cx);
    app.finish(cx);
    app.event(
        2,
        Event::AssistantMessage(AssistantMessage {
            message_id: "new".into(),
            content: vec![ContentBlock {
                block: Some(Block::Text(TextBlock {
                    text: "**answer**".into(),
                    ..Default::default()
                })),
            }],
            ..Default::default()
        }),
        cx,
    );
    assert!(app.commands.is_empty());
    app.event(3, success(), cx);
    let Ok(Command::Query(Query::GetSpeechSettings(request))) = app.commands.try_recv() else {
        panic!("expected one speech settings lookup");
    };
    cx.update(|_, cx| {
        assert_eq!(playback::active(cx), Some("new"));
        assert!(playback::loading(cx));
    });
    app.finish(cx);
    assert!(app.commands.is_empty());
    app.reconnect(cx);
    assert!(request.reply.is_closed());
    cx.update(|_, cx| assert_eq!(playback::active(cx), None));
}
