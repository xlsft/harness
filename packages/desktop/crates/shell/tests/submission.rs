#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::TestAppContext;
use harness_links::DeepLink;
use harness_shell::Command;
use harness_wire::harness::{agent::v1::SendUserMessageRequest, llm::v1::content_block::Block};
use replay::Replay;
use uuid::Uuid;

fn text(request: &SendUserMessageRequest) -> &str {
    let Some(Block::Text(text)) = &request.content[0].block else {
        panic!("expected text")
    };
    &text.text
}

#[gpui::test]
fn reconnecting_as_another_user_never_submits_the_prior_draft(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.reconnect_as("https://team.test", "first@example.test", cx);
    cx.simulate_keystrokes("p r i v a t e");
    app.connecting(cx);
    app.reconnect_as("https://team.test", "second@example.test", cx);
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("n e w enter");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Create(_))));
    app.open(cx);
    app.finish(cx);
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Send(request)) if text(&request) == "new"
    ));
}

#[gpui::test]
fn same_email_at_a_different_server_does_not_inherit_drafts(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.reconnect_as("https://first.test", "user@example.test", cx);
    cx.simulate_keystrokes("p r i v a t e");
    app.reconnect_as("https://second.test", "user@example.test", cx);
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn incomplete_identity_cannot_restore_or_retain_a_draft(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_keystrokes("a");
    app.reconnect_as("", "test@example.com", cx);
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("b");
    app.reconnect(cx);
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn verified_same_account_reconnect_keeps_the_unsent_draft(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.reconnect_as("https://team.test", "user@example.test", cx);
    cx.simulate_keystrokes("h i");
    app.reconnect_as("https://team.test", "user@example.test", cx);
    cx.simulate_keystrokes("enter");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Create(_))));
    app.open(cx);
    app.finish(cx);
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Send(request)) if text(&request) == "hi"
    ));
}

#[gpui::test]
fn first_submit_waits_for_replay_then_retries_with_the_same_uuid(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_keystrokes("h i shift-enter o k");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("enter enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Create(request)) if request.cwd.is_empty())
    );
    assert!(app.commands.is_empty());
    app.open(cx);
    assert!(app.commands.is_empty());
    app.finish(cx);
    let Command::Send(request) = app.commands.try_recv().unwrap() else {
        panic!("expected the first message");
    };
    assert_eq!(request.session_id, "chat");
    assert_eq!(text(&request), "hi\nok");
    assert!(Uuid::parse_str(&request.uuid).is_ok());
    app.fail(cx);
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("enter");
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Send(retry)) if retry == request
    ));
    app.acknowledge(cx);
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn link_prompt_remains_an_editable_draft_until_enter(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.shell.update_in(cx, |shell, window, cx| {
        shell.open_link(
            DeepLink::New {
                prompt: "review".into(),
                folder: String::new(),
                folder_dropped: false,
            },
            window,
            cx,
        );
    });
    cx.run_until_parked();
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("space i t");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Create(request)) if request.cwd.is_empty())
    );
    app.open(cx);
    app.finish(cx);
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Send(request))
            if request.session_id == "chat" && text(&request) == "review it"
    ));
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn opening_a_linked_session_never_submits_during_or_after_replay(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    app.list(cx);
    app.shell.update_in(cx, |shell, window, cx| {
        shell.open_link(
            DeepLink::Session {
                id: "chat".into(),
                prompt: "check logs".into(),
            },
            window,
            cx,
        );
    });
    cx.run_until_parked();
    assert!(matches!(app.commands.try_recv(), Ok(Command::Open(id)) if id == "chat"));
    app.open(cx);
    app.history(cx);
    assert!(app.commands.is_empty());
    app.finish(cx);
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("enter");
    assert!(matches!(
        app.commands.try_recv(),
        Ok(Command::Send(request))
            if request.session_id == "chat" && text(&request) == "check logs"
    ));
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn submission_locks_navigation_and_decisions_until_acknowledged(cx: &mut TestAppContext) {
    use gpui::{point, px, size};
    use harness_wire::harness::agent::v1::respond_to_permission_request::Decision;

    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.simulate_keystrokes("h i enter");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Create(_))));
    app.open(cx);
    app.finish(cx);
    assert!(matches!(app.commands.try_recv(), Ok(Command::Send(_))));
    app.permission(cx);
    let new_session = cx.debug_bounds("sidebar-new").unwrap().center();
    let actions = cx.debug_bounds("permission-actions").unwrap();
    let deny = point(actions.left() + px(12.), actions.center().y);
    cx.simulate_click(new_session, Default::default());
    cx.simulate_click(deny, Default::default());
    assert!(app.commands.is_empty());

    app.acknowledge(cx);
    cx.simulate_click(deny, Default::default());
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Permission(request))
        if request.request_id == "permission" && request.decision() == Decision::Deny)
    );
    cx.simulate_click(deny, Default::default());
    cx.simulate_click(new_session, Default::default());
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn pasted_image_survives_open_and_retry_but_clears_on_ack(cx: &mut TestAppContext) {
    use gpui::{ClipboardItem, Image, ImageFormat};
    use harness_input::Edit;
    let (app, cx) = Replay::start(cx);
    let mut data = std::io::Cursor::new(Vec::new());
    image::DynamicImage::new_rgba8(1, 1)
        .write_to(&mut data, image::ImageFormat::Png)
        .unwrap();
    let image = Image::from_bytes(ImageFormat::Png, data.into_inner());
    cx.write_to_clipboard(ClipboardItem::new_image(&image));
    cx.dispatch_action(Edit::Paste);
    cx.run_until_parked();
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("enter");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Create(_))));
    app.open(cx);
    app.finish(cx);
    let Command::Send(request) = app.commands.try_recv().unwrap() else {
        panic!("expected pasted image")
    };
    assert_eq!(request.content.len(), 1);
    assert!(
        matches!(&request.content[0].block, Some(Block::Image(block)) if block.media_type == "image/png" && block.data == image.bytes)
    );
    app.fail(cx);
    cx.simulate_keystrokes("enter");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Send(retry)) if retry == request));
    app.fail(cx);
    cx.dispatch_action(Edit::Paste);
    cx.run_until_parked();
    cx.simulate_keystrokes("enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::Send(edited)) if edited.uuid != request.uuid && edited.content.len() == 2)
    );
    app.acknowledge(cx);
    cx.simulate_keystrokes("enter");
    assert!(app.commands.is_empty());
}
