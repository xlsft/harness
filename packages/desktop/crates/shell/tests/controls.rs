#[path = "test/fixtures/models.rs"]
mod models;
#[path = "test/fixtures/profile.rs"]
mod profile;
#[path = "test/fixtures/replay.rs"]
pub mod replay;

use gpui::{KeyUpEvent, Keystroke, TestAppContext, VisualTestContext, px, size};
use harness_shell::Command;
use harness_wire::harness::{agent::v1::PermissionMode, llm::v1::Effort};
use replay::{Replay, click};

fn open(cx: &mut TestAppContext) -> (Replay, &mut VisualTestContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    assert!(app.commands.is_empty());
    (app, cx)
}

fn activate_last(cx: &mut VisualTestContext) {
    // GPUI menus activate on key release. simulate_keystrokes only sends KeyDown.
    cx.simulate_keystrokes("end enter");
    cx.simulate_event(KeyUpEvent {
        keystroke: Keystroke::parse("enter").unwrap(),
    });
}

fn choose(app: &Replay, cx: &mut VisualTestContext, control: &'static str) {
    click(cx, control);
    if control == "composer-model" && !app.commands.is_empty() {
        models::list(app, cx);
    }
    assert!(app.commands.is_empty());
    let panel = cx.debug_bounds("menu-panel").unwrap();
    assert!(panel.bottom() <= cx.debug_bounds(control).unwrap().top());
    if control == "composer-effort" {
        let track = cx.debug_bounds("menu-range").unwrap();
        let end = gpui::point(track.right() - px(8.), track.center().y);
        cx.simulate_mouse_move(end, None, Default::default());
        cx.simulate_click(end, Default::default());
        cx.run_until_parked();
        cx.simulate_keystrokes("escape");
    } else {
        click(cx, "menu-item-1");
    }
}

fn select(app: &Replay, cx: &mut VisualTestContext, control: &'static str) -> Command {
    choose(app, cx, control);
    let request = app
        .commands
        .try_recv()
        .expect("expected a single selector mutation");
    assert!(app.commands.is_empty());
    request
}

#[gpui::test]
fn selectors_dispatch_catalog_values_and_wait_for_acknowledgement(cx: &mut TestAppContext) {
    let (app, cx) = open(cx);
    app.finish(cx);
    assert!(
        matches!(select(&app, cx, "composer-model"), Command::SetModel(request)
        if request.session_id == "chat" && request.model == "other" && request.engine.is_empty())
    );
    click(cx, "composer-effort");
    activate_last(cx);
    assert!(app.commands.is_empty());
    app.resolve(cx);
    assert!(
        matches!(select(&app, cx, "composer-effort"), Command::SetEffort(request)
        if request.session_id == "chat" && request.effort() == Effort::High && request.level_id.is_empty())
    );
    app.resolve(cx);
    assert!(
        matches!(select(&app, cx, "composer-mode"), Command::SetPermissionMode(request)
        if request.session_id == "chat" && request.mode() == PermissionMode::Plan)
    );
}

#[gpui::test]
fn acp_selectors_preserve_the_agents_option_ids(cx: &mut TestAppContext) {
    let (app, cx) = open(cx);
    app.finish_acp(cx);
    assert!(
        matches!(select(&app, cx, "composer-model"), Command::SetModel(request)
        if request.session_id == "chat" && request.model == "advanced" && request.engine == "acp:demo")
    );
    app.resolve(cx);
    assert!(
        matches!(select(&app, cx, "composer-effort"), Command::SetEffort(request)
        if request.session_id == "chat" && request.effort() == Effort::Unspecified && request.level_id == "deep")
    );
    app.resolve(cx);
    assert!(
        matches!(select(&app, cx, "composer-mode"), Command::SetAcpMode(request)
        if request.session_id == "chat" && request.mode_id == "review")
    );
}

#[gpui::test]
fn escape_dismisses_and_failed_changes_can_be_retried(cx: &mut TestAppContext) {
    let (app, cx) = open(cx);
    app.finish(cx);
    click(cx, "composer-mode");
    assert!(cx.debug_bounds("menu-item-1").is_some());
    assert!(cx.debug_bounds("menu-item-2").is_none());
    // GPUI retains debug bounds after a redraw. Verify dismissal by hitting the former target.
    let last = cx.debug_bounds("menu-item-1").unwrap().center();
    cx.simulate_keystrokes("escape");
    cx.simulate_click(last, Default::default());
    assert!(app.commands.is_empty());
    click(cx, "composer-mode");
    click(cx, "menu-item-0");
    assert!(app.commands.is_empty());
    let Command::SetPermissionMode(first) = select(&app, cx, "composer-mode") else {
        panic!("expected a permission mode change")
    };
    app.fail(cx);
    click(cx, "composer-mode");
    activate_last(cx);
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::SetPermissionMode(retry))
        if retry == first)
    );
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn new_session_choices_stay_local_until_submission_and_survive_failure(cx: &mut TestAppContext) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    for selector in ["composer-model", "composer-effort", "composer-mode"] {
        choose(&app, cx, selector);
        assert!(app.commands.is_empty());
    }
    click(cx, "composer");
    cx.simulate_keystrokes("h i enter");
    let Ok(Command::Create(first)) = app.commands.try_recv() else {
        panic!("expected a single creation request")
    };
    assert_eq!(first.model, "other");
    assert_eq!(first.effort(), Effort::High);
    assert_eq!(first.permission_mode(), PermissionMode::Plan);
    assert!(app.commands.is_empty());
    app.fail(cx);
    click(cx, "composer");
    cx.simulate_keystrokes("enter");
    assert!(matches!(app.commands.try_recv(), Ok(Command::Create(retry)) if retry == first));
    assert!(app.commands.is_empty());
}

fn cycle(app: &Replay, cx: &mut VisualTestContext) -> Command {
    click(cx, "composer-mode");
    cx.simulate_keystrokes("escape shift-tab");
    assert!(app.commands.is_empty());
    click(cx, "composer");
    cx.simulate_keystrokes("shift-tab shift-tab");
    let choice = app.commands.try_recv().expect("expected a mode change");
    assert!(app.commands.is_empty());
    choice
}

#[gpui::test]
fn shift_tab_cycles_permissions_only_in_the_focused_editor(cx: &mut TestAppContext) {
    let (app, cx) = open(cx);
    app.finish(cx);
    assert!(
        matches!(cycle(&app, cx), Command::SetPermissionMode(request)
        if request.session_id == "chat" && request.mode() == PermissionMode::Plan)
    );
}

#[gpui::test]
fn shift_tab_uses_the_agent_cycle_in_acp_sessions(cx: &mut TestAppContext) {
    let (app, cx) = open(cx);
    app.finish_acp(cx);
    assert!(matches!(cycle(&app, cx), Command::SetAcpMode(request)
        if request.session_id == "chat" && request.mode_id == "review"));
}

#[gpui::test]
fn model_search_filters_the_display_name_and_activates_the_first_match(cx: &mut TestAppContext) {
    let (app, cx) = open(cx);
    app.finish(cx);
    click(cx, "composer-model");
    models::list(&app, cx);
    cx.simulate_keystrokes("s e c o n d");
    cx.simulate_keystrokes("enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::SetModel(request))
        if request.session_id == "chat" && request.model == "other")
    );
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn favorite_reorders_the_menu_without_switching_the_active_model(cx: &mut TestAppContext) {
    let (app, cx) = open(cx);
    app.finish(cx);
    click(cx, "composer-model");
    models::list(&app, cx);
    click(cx, "pin-other");
    assert!(app.commands.is_empty());
    app.shell
        .read_with(cx, |shell, _| assert_eq!(shell.pinned_models(), &["other"]));
    click(cx, "menu-item-0");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::SetModel(request)) if request.model == "other")
    );
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn a_draft_uses_the_agent_engine_even_if_the_model_id_matches_a_server_model(
    cx: &mut TestAppContext,
) {
    let (app, cx) = Replay::start(cx);
    cx.simulate_resize(size(px(1440.), px(900.)));
    cx.run_until_parked();
    click(cx, "composer-model");
    models::list(&app, cx);
    click(cx, "menu-item-2");
    choose(&app, cx, "composer-effort");
    choose(&app, cx, "composer-mode");
    assert!(app.commands.is_empty());
    click(cx, "composer");
    cx.simulate_keystrokes("h i enter");
    let Ok(Command::Create(request)) = app.commands.try_recv() else {
        panic!("expected the agent creation request")
    };
    assert_eq!(request.model, "local");
    assert_eq!(request.engine, "acp:demo");
    assert_eq!(request.acp_effort_id, "extended");
    assert_eq!(request.acp_mode_id, "apply");
    assert_eq!(request.effort(), Effort::Unspecified);
    assert_eq!(request.permission_mode(), PermissionMode::Unspecified);
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn an_active_server_session_cannot_switch_to_an_agent(cx: &mut TestAppContext) {
    let (app, cx) = open(cx);
    app.finish(cx);
    click(cx, "composer-model");
    models::list(&app, cx);
    click(cx, "menu-item-2");
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn acp_probes_read_only_cached_models_until_the_picker_closes(cx: &mut TestAppContext) {
    use std::time::Duration;

    let (app, cx) = open(cx);
    app.finish(cx);
    cx.update(|window, _| window.activate_window());
    cx.run_until_parked();
    click(cx, "composer-model");
    models::probing(&app, cx);
    cx.background_executor
        .advance_clock(Duration::from_millis(1499));
    cx.run_until_parked();
    assert!(app.commands.is_empty());
    cx.background_executor
        .advance_clock(Duration::from_millis(1));
    cx.run_until_parked();
    let pending = models::request(&app);
    assert!(!pending.request.refresh && pending.request.cached_only);
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    assert!(pending.reply.is_closed());

    click(cx, "composer-model");
    models::probing(&app, cx);
    click(cx, "composer-model");
    cx.background_executor.advance_clock(Duration::from_secs(3));
    cx.run_until_parked();
    assert!(app.commands.is_empty());

    click(cx, "composer-model");
    models::probing(&app, cx);
    cx.background_executor
        .advance_clock(Duration::from_millis(1500));
    cx.run_until_parked();
    models::list(&app, cx);
    cx.background_executor.advance_clock(Duration::from_secs(3));
    cx.run_until_parked();
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn effort_arrows_clamp_and_submit_one_change(cx: &mut TestAppContext) {
    let (app, cx) = open(cx);
    app.finish(cx);
    click(cx, "composer-effort");
    cx.simulate_keystrokes("left down home");
    assert!(app.commands.is_empty());
    cx.simulate_keystrokes("right");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::SetEffort(request)) if request.effort() == Effort::High)
    );
    assert!(app.commands.is_empty());
}

#[gpui::test]
fn retrying_a_failed_agent_keeps_the_picker_open_and_cancels_the_previous_poll(
    cx: &mut TestAppContext,
) {
    let (app, cx) = open(cx);
    app.finish(cx);
    click(cx, "composer-model");
    models::probing(&app, cx);
    click(cx, "retry-acp:offline");
    let retry = models::request(&app);
    assert!(retry.request.refresh && !retry.request.cached_only);
    cx.background_executor
        .advance_clock(std::time::Duration::from_secs(3));
    cx.run_until_parked();
    assert!(app.commands.is_empty());
    click(cx, "menu-item-1");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::SetModel(request)) if request.model == "other")
    );
    assert!(retry.reply.is_closed());
}

#[gpui::test]
fn model_search_resets_keyboard_position_and_skips_unavailable_favorites(cx: &mut TestAppContext) {
    let (app, cx) = Replay::configure(cx, |mut shell, _| {
        shell.set_pinned_models(vec!["other".into(), "acp:demo/local".into()]);
        shell
    });
    cx.simulate_resize(size(px(1440.), px(900.)));
    app.open(cx);
    app.finish(cx);
    click(cx, "composer-model");
    models::list(&app, cx);
    cx.simulate_keystrokes("down m o d e l enter");
    assert!(
        matches!(app.commands.try_recv(), Ok(Command::SetModel(request)) if request.model == "other")
    );
}
