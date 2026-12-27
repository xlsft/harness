#[path = "test/fixtures/dictation.rs"]
mod dictation;
#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::TestAppContext;
use harness_actions::{Command, Query};
use harness_wire::harness::llm::v1::content_block::Block;

#[gpui::test]
fn dictation_cancelling_before_permission_or_during_capture_never_uploads(cx: &mut TestAppContext) {
    let (app, cx) = dictation::open(cx);
    dictation::press(cx, 1);
    let Ok(Command::Query(Query::GetSpeechSettings(settings))) = app.commands.try_recv() else {
        panic!("expected a settings request")
    };
    dictation::press(cx, 0);
    assert!(settings.reply.is_closed());
    dictation::start(&app, cx);
    dictation::press(cx, 2);
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn dictation_insert_keeps_the_draft_and_only_send_submits_it(cx: &mut TestAppContext) {
    let (app, cx) = dictation::open(cx);
    cx.simulate_keystrokes("a b");
    dictation::start(&app, cx);
    dictation::transcribe(&app, cx, false);
    assert!(app.commands.is_empty());
    dictation::start(&app, cx);
    dictation::transcribe(&app, cx, true);
    let Ok(Command::Send(message)) = app.commands.try_recv() else {
        panic!("expected submitted draft")
    };
    assert!(
        matches!(message.content[0].block.as_ref(), Some(Block::Text(text)) if text.text == "ab spoken spoken")
    );
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn dictation_cancelling_a_pending_transcription_revokes_send(cx: &mut TestAppContext) {
    let (app, cx) = dictation::open(cx);
    dictation::start(&app, cx);
    dictation::press(cx, 0);
    let Ok(Command::Query(Query::TranscribeAudio(call))) = app.commands.try_recv() else {
        panic!("expected a transcription request")
    };
    dictation::press(cx, 0);
    assert!(call.reply.is_closed());
    assert!(app.commands.is_empty());
}
