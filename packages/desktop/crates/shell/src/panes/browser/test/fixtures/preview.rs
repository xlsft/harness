use super::*;
use gpui::{MouseButton, TestAppContext, VisualTestContext, WeakEntity, point, size};
use harness_actions::{Command, Query, Service};

fn fixture(
    cx: &mut TestAppContext,
) -> (
    Entity<Preview>,
    async_channel::Receiver<Command>,
    &mut VisualTestContext,
) {
    struct Host(Entity<Preview>);
    impl Render for Host {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            pane::frame().child(self.0.clone())
        }
    }

    let (commands, requests) = async_channel::bounded(8);
    let context = PaneContext {
        shell: WeakEntity::new_invalid(),
        service: Service::new(commands),
        session_id: "s".into(),
        session: None,
        section: None,
    };
    let (host, cx) = cx.add_window_view(|_, cx| Host(Preview::new(context, cx)));
    cx.simulate_resize(size(px(720.), px(480.)));
    cx.run_until_parked();
    let preview = host.read_with(cx, |host, _| host.0.clone());
    preview.update(cx, |pane, cx| pane.set_visible(true, cx));
    cx.run_until_parked();
    respond(&requests, &["a", "b"]);
    cx.run_until_parked();
    (preview, requests, cx)
}

fn respond(requests: &async_channel::Receiver<Command>, ids: &[&str]) {
    let Command::Query(Query::ListPreviewServers(list)) = requests.try_recv().unwrap() else {
        panic!("expected preview list")
    };
    list.reply
        .try_send(Ok(ListPreviewServersResponse {
            servers: ids
                .iter()
                .map(|id| PreviewServer {
                    server_id: (*id).into(),
                    name: (*id).into(),
                    status: Status::Running as i32,
                    ..Default::default()
                })
                .collect(),
        }))
        .unwrap();
}

#[gpui::test]
fn releasing_a_removed_servers_stop_button_does_not_stop_its_replacement(cx: &mut TestAppContext) {
    let (preview, requests, cx) = fixture(cx);
    let first = cx.debug_bounds("preview-server-a").unwrap();
    let stop = point(first.right() - px(25.), first.center().y);
    cx.simulate_mouse_move(stop, None, Default::default());
    cx.simulate_mouse_down(stop, MouseButton::Left, Default::default());
    cx.run_until_parked();
    assert!(requests.is_empty());

    preview.update(cx, |pane, cx| pane.refresh(cx));
    cx.run_until_parked();
    respond(&requests, &["b"]);
    cx.run_until_parked();
    assert_eq!(cx.debug_bounds("preview-server-b"), Some(first));
    cx.simulate_mouse_up(stop, MouseButton::Left, Default::default());
    cx.run_until_parked();
    assert!(requests.is_empty());

    cx.simulate_click(stop, Default::default());
    cx.run_until_parked();
    let Command::Query(Query::StopPreviewServer(call)) = requests.try_recv().unwrap() else {
        panic!("expected direct stop on a fresh click")
    };
    assert_eq!(call.request.server_id, "b");
    assert!(requests.is_empty());
}

#[gpui::test]
fn stops_are_direct_independent_and_keep_failures_on_the_requested_server(cx: &mut TestAppContext) {
    let (preview, requests, cx) = fixture(cx);
    let mut first = None;
    for (selector, id) in [("preview-server-a", "a"), ("preview-server-b", "b")] {
        let bounds = cx.debug_bounds(selector).unwrap();
        assert_eq!(bounds.size.height, px(30.));
        let stop = point(bounds.right() - px(25.), bounds.center().y);
        cx.simulate_mouse_move(stop, None, Default::default());
        cx.simulate_click(stop, Default::default());
        cx.run_until_parked();
        let Command::Query(Query::StopPreviewServer(call)) = requests.try_recv().unwrap() else {
            panic!("expected direct stop")
        };
        assert_eq!(call.request.session_id, "s");
        assert_eq!(call.request.server_id, id);
        cx.simulate_click(stop, Default::default());
        cx.run_until_parked();
        assert!(requests.is_empty());
        if id == "a" {
            first = Some(call);
        } else {
            call.reply.try_send(Err("offline".into())).unwrap();
        }
    }
    cx.run_until_parked();
    respond(&requests, &["a", "b"]);
    cx.run_until_parked();
    preview.read_with(cx, |pane, _| {
        assert!(pane.stops["a"].loading());
        assert_eq!(pane.stops["b"].error(), Some("offline"));
    });
    first
        .unwrap()
        .reply
        .try_send(Ok(StopPreviewServerResponse::default()))
        .unwrap();
    cx.run_until_parked();
    respond(&requests, &["b"]);
    cx.run_until_parked();
    preview.update(cx, |pane, cx| {
        assert!(!pane.stops.contains_key("a"));
        assert_eq!(pane.stops["b"].error(), Some("offline"));
        pane.stop("a".into(), cx);
    });
    cx.run_until_parked();
    let remaining = cx.debug_bounds("preview-server-b").unwrap();
    let retry = point(remaining.right() - px(25.), remaining.center().y);
    cx.simulate_mouse_move(retry, None, Default::default());
    cx.simulate_click(retry, Default::default());
    cx.run_until_parked();
    preview.read_with(cx, |pane, _| assert_eq!(pane.stops["b"].error(), None));
    let Command::Query(Query::StopPreviewServer(retry)) = requests.try_recv().unwrap() else {
        panic!("expected retry")
    };
    assert_eq!(retry.request.server_id, "b");
    assert!(requests.is_empty());
}

#[gpui::test]
fn logs_follow_changes_only_within_eight_pixels_of_the_end(cx: &mut TestAppContext) {
    use harness_wire::harness::agent::v1::GetPreviewLogsResponse;

    let (preview, requests, cx) = fixture(cx);
    let deliver = |count: usize, errors_only: bool| {
        let Command::Query(Query::GetPreviewLogs(call)) = requests.try_recv().unwrap() else {
            panic!("expected preview log request")
        };
        assert_eq!(call.request.server_id, "a");
        assert_eq!(call.request.errors_only, errors_only);
        call.reply
            .try_send(Ok(GetPreviewLogsResponse {
                lines: (0..count).map(|line| format!("log {line}")).collect(),
                truncated: false,
            }))
            .unwrap();
    };
    preview.update(cx, |pane, cx| pane.select("a".into(), false, cx));
    cx.run_until_parked();
    deliver(40, false);
    cx.run_until_parked();
    let output = preview.read_with(cx, |pane, _| pane.output.clone());
    let end = output.max_offset().height;
    assert!(end > px(8.));
    assert_eq!(output.offset().y, -end);

    preview.update(cx, |pane, cx| pane.read_logs(cx));
    cx.run_until_parked();
    let reading = -end + px(8.);
    output.set_offset(point(px(0.), reading));
    deliver(60, false);
    cx.run_until_parked();
    assert!(output.max_offset().height > end);
    assert_eq!(output.offset().y, reading);

    preview.update(cx, |pane, cx| pane.read_logs(cx));
    cx.run_until_parked();
    output.set_offset(point(px(0.), -output.max_offset().height + px(7.)));
    deliver(80, false);
    cx.run_until_parked();
    assert_eq!(output.offset().y, -output.max_offset().height);

    output.set_offset(point(px(0.), px(0.)));
    preview.update(cx, |pane, cx| pane.select("a".into(), true, cx));
    cx.run_until_parked();
    deliver(30, true);
    cx.run_until_parked();
    preview.read_with(cx, |pane, _| {
        assert!(pane.output.max_offset().height > px(0.));
        assert_eq!(pane.output.offset().y, -pane.output.max_offset().height);
    });
}

#[gpui::test]
fn clicking_the_log_filter_replaces_the_read_and_closing_rejects_late_results(
    cx: &mut TestAppContext,
) {
    let (preview, requests, cx) = fixture(cx);
    let read = |id: &str, errors_only: bool| {
        let Command::Query(Query::GetPreviewLogs(call)) = requests.try_recv().unwrap() else {
            panic!("expected logs")
        };
        assert_eq!(call.request.server_id, id);
        assert_eq!(call.request.errors_only, errors_only);
        call.reply
    };
    preview.update(cx, |pane, cx| pane.select("a".into(), false, cx));
    cx.run_until_parked();
    let original = read("a", false);
    let filter = cx.debug_bounds("preview-filter").unwrap();
    assert_eq!(
        filter.top(),
        cx.debug_bounds("preview-server-b").unwrap().bottom()
    );
    assert_eq!(filter.size.height, px(27.));
    let label = point(filter.left() + px(48.), filter.center().y);
    cx.simulate_mouse_move(label, None, Default::default());
    cx.simulate_click(label, Default::default());
    cx.run_until_parked();
    let filtered = read("a", true);
    assert!(original.is_closed());
    preview.update(cx, |pane, cx| {
        pane.select("b".into(), pane.filter.errors_only, cx)
    });
    cx.run_until_parked();
    let other = read("b", true);
    assert!(filtered.is_closed());
    preview.update(cx, |pane, cx| {
        pane.select(String::new(), pane.filter.errors_only, cx)
    });
    cx.run_until_parked();
    assert!(other.is_closed());
    assert!(requests.is_empty());
    preview.read_with(cx, |pane, _| {
        assert!(pane.logs.data().is_none());
        assert!(pane.logs.error().is_none());
        assert!(!pane.logs.loading());
    });
}

#[gpui::test]
fn log_failures_stay_between_the_filter_and_the_last_successful_output(cx: &mut TestAppContext) {
    let (preview, requests, cx) = fixture(cx);
    cx.simulate_resize(size(px(320.), px(480.)));
    preview.update(cx, |pane, cx| pane.select("a".into(), false, cx));
    cx.run_until_parked();
    let reply = |result| {
        let Command::Query(Query::GetPreviewLogs(call)) = requests.try_recv().unwrap() else {
            panic!("expected logs")
        };
        call.reply.try_send(result).unwrap();
    };
    let pending = cx.debug_bounds("preview-log-output").unwrap();
    reply(Ok(GetPreviewLogsResponse {
        lines: vec!["previous".into()],
        truncated: false,
    }));
    cx.run_until_parked();
    let filter = cx.debug_bounds("preview-filter").unwrap();
    let clean = cx.debug_bounds("preview-log-output").unwrap();
    assert_eq!(clean.top(), filter.bottom());
    assert_eq!(pending, clean);

    preview.update(cx, |pane, cx| pane.read_logs(cx));
    cx.run_until_parked();
    reply(Err("offline".into()));
    cx.run_until_parked();
    let failure = cx.debug_bounds("preview-log-failure").unwrap();
    assert_eq!(failure.top(), filter.bottom());
    assert_eq!(failure.size.height, px(20.));
    let output = cx.debug_bounds("preview-log-output").unwrap();
    assert_eq!(output.top(), failure.bottom());
    assert_eq!(output.size, clean.size);
    preview.read_with(cx, |pane, _| {
        assert_eq!(pane.logs.data().unwrap().lines, ["previous"])
    });

    preview.update(cx, |pane, cx| pane.read_logs(cx));
    cx.run_until_parked();
    reply(Ok(GetPreviewLogsResponse::default()));
    cx.run_until_parked();
    assert_eq!(
        cx.debug_bounds("preview-log-output").unwrap().top(),
        filter.bottom()
    );
    preview.read_with(cx, |pane, _| {
        assert_eq!(pane.logs.error(), None);
        assert!(pane.logs.data().unwrap().lines.is_empty());
    });
}

#[gpui::test]
fn long_identifiers_scroll_sideways_and_ordinary_log_messages_wrap(cx: &mut TestAppContext) {
    let (preview, requests, cx) = fixture(cx);
    cx.simulate_resize(size(px(320.), px(480.)));
    preview.update(cx, |pane, cx| pane.select("a".into(), false, cx));
    cx.run_until_parked();
    let reply = |lines| {
        let Command::Query(Query::GetPreviewLogs(call)) = requests.try_recv().unwrap() else {
            panic!("expected logs")
        };
        call.reply
            .try_send(Ok(GetPreviewLogsResponse {
                lines,
                truncated: false,
            }))
            .unwrap();
    };
    reply(vec!["Я".repeat(160)]);
    cx.run_until_parked();
    let output = preview.read_with(cx, |pane, _| pane.output.clone());
    assert_eq!(output.bounds().size.width, px(320.));
    assert!(output.max_offset().width > px(0.));
    assert_eq!(output.max_offset().height, px(0.));
    let single = output.bounds().size.height;
    output.set_offset(point(-output.max_offset().width, px(0.)));
    preview.update(cx, |pane, cx| pane.read_logs(cx));
    cx.run_until_parked();
    reply(vec!["short words ".repeat(12)]);
    cx.run_until_parked();
    assert_eq!(output.max_offset().width, px(0.));
    assert_eq!(output.offset().x, px(0.));
    assert!(output.bounds().size.height > single);

    preview.update(cx, |pane, cx| pane.read_logs(cx));
    cx.run_until_parked();
    reply(vec!["short words ".repeat(12); 40]);
    cx.run_until_parked();
    assert_eq!(output.bounds().size.height, px(200.));
    assert!(output.max_offset().height > px(0.));
    assert_eq!(output.offset().y, -output.max_offset().height);
    preview.update(cx, |pane, cx| pane.select("b".into(), false, cx));
    preview.read_with(cx, |pane, _| assert!(pane.log_rows.is_empty()));
}

#[gpui::test]
fn list_failure_preserves_server_rows_and_refreshes_the_selected_logs(cx: &mut TestAppContext) {
    let (preview, requests, cx) = fixture(cx);
    preview.update(cx, |pane, cx| pane.select("a".into(), false, cx));
    cx.run_until_parked();
    let Command::Query(Query::GetPreviewLogs(first)) = requests.try_recv().unwrap() else {
        panic!("expected initial logs")
    };
    first
        .reply
        .try_send(Ok(GetPreviewLogsResponse::default()))
        .unwrap();
    cx.run_until_parked();
    let filter = cx.debug_bounds("preview-filter").unwrap();
    preview.update(cx, |pane, cx| pane.refresh(cx));
    cx.run_until_parked();
    let Command::Query(Query::ListPreviewServers(list)) = requests.try_recv().unwrap() else {
        panic!("expected server refresh")
    };
    list.reply.try_send(Err("offline".into())).unwrap();
    cx.run_until_parked();
    let Command::Query(Query::GetPreviewLogs(retry)) = requests.try_recv().unwrap() else {
        panic!("expected independent log refresh")
    };
    assert_eq!(retry.request.server_id, "a");
    assert_eq!(cx.debug_bounds("preview-filter"), Some(filter));
    preview.read_with(cx, |pane, _| {
        assert_eq!(pane.list.data().unwrap().servers.len(), 2);
        assert_eq!(pane.list.error(), Some("offline"));
        assert!(pane.logs.loading());
    });
}

#[test]
fn preview_minimum_width_follows_unicode_breaks_and_display_columns() {
    assert_eq!(minimum_columns(""), 0);
    assert_eq!(minimum_columns("abc_123 xyz"), 7);
    assert_eq!(minimum_columns("ответ сервера"), 7);
    assert_eq!(minimum_columns("e\u{301}"), 1);
    assert_eq!(minimum_columns("漢字"), 2);
    assert_eq!(minimum_columns("x\u{a0}y"), 3);
}

#[gpui::test]
fn a_confirmed_stop_retires_the_open_logs_even_if_the_next_poll_fails(cx: &mut TestAppContext) {
    let (preview, requests, cx) = fixture(cx);
    preview.update(cx, |pane, cx| {
        pane.select("a".into(), true, cx);
    });
    cx.run_until_parked();
    let Command::Query(Query::GetPreviewLogs(logs)) = requests.try_recv().unwrap() else {
        panic!("expected logs")
    };
    preview.update(cx, |pane, cx| pane.refresh(cx));
    cx.run_until_parked();
    let Command::Query(Query::ListPreviewServers(old)) = requests.try_recv().unwrap() else {
        panic!("expected an in-flight poll")
    };
    let row = cx.debug_bounds("preview-server-a").unwrap();
    let stop = point(row.right() - px(25.), row.center().y);
    cx.simulate_mouse_move(stop, None, Default::default());
    cx.simulate_click(stop, Default::default());
    cx.run_until_parked();
    let Command::Query(Query::StopPreviewServer(call)) = requests.try_recv().unwrap() else {
        panic!("expected stop")
    };
    assert_eq!(call.request.server_id, "a");
    call.reply
        .try_send(Ok(StopPreviewServerResponse {
            server: Some(PreviewServer {
                server_id: "a".into(),
                status: Status::Stopped as i32,
                ..Default::default()
            }),
        }))
        .unwrap();
    cx.run_until_parked();
    assert!(old.reply.is_closed());
    assert!(logs.reply.is_closed());
    assert_eq!(cx.debug_bounds("preview-server-b"), Some(row));
    let Command::Query(Query::ListPreviewServers(new)) = requests.try_recv().unwrap() else {
        panic!("expected a fresh poll")
    };
    new.reply.try_send(Err("offline".into())).unwrap();
    cx.run_until_parked();
    preview.update(cx, |pane, cx| {
        assert!(pane.filter.server_id.is_empty());
        assert!(pane.filter.errors_only);
        assert!(!pane.logs.loading());
        assert!(pane.logs.data().is_none());
        assert!(pane.log_rows.is_empty());
        pane.stop("a".into(), cx);
    });
    cx.run_until_parked();
    assert!(requests.is_empty());
    assert_eq!(cx.debug_bounds("preview-server-b"), Some(row));
    preview.update(cx, |pane, cx| pane.refresh(cx));
    cx.run_until_parked();
    respond(&requests, &["b"]);
    cx.run_until_parked();
    preview.read_with(cx, |pane, _| assert!(pane.stops.is_empty()));
}

#[gpui::test]
fn exited_server_opens_and_closes_logs_from_the_remaining_action(cx: &mut TestAppContext) {
    let (preview, requests, cx) = fixture(cx);
    preview.update(cx, |pane, cx| pane.refresh(cx));
    cx.run_until_parked();
    let Command::Query(Query::ListPreviewServers(list)) = requests.try_recv().unwrap() else {
        panic!("expected list")
    };
    list.reply
        .try_send(Ok(ListPreviewServersResponse {
            servers: vec![PreviewServer {
                server_id: "done".into(),
                name: "done".into(),
                status: Status::Exited as i32,
                exit_code: 1,
                ..Default::default()
            }],
        }))
        .unwrap();
    cx.run_until_parked();
    let toggle = |cx: &mut VisualTestContext| {
        let row = cx.debug_bounds("preview-server-done").unwrap();
        let button = point(row.right() - px(25.), row.center().y);
        cx.simulate_mouse_move(button, None, Default::default());
        cx.simulate_click(button, Default::default());
        cx.run_until_parked();
    };
    toggle(cx);
    let Command::Query(Query::GetPreviewLogs(logs)) = requests.try_recv().unwrap() else {
        panic!("expected logs for the exited process")
    };
    assert_eq!(logs.request.server_id, "done");
    toggle(cx);
    assert!(logs.reply.is_closed());
    preview.read_with(cx, |pane, _| {
        assert!(pane.filter.server_id.is_empty());
        assert!(!pane.logs.loading());
    });
    assert!(requests.is_empty());
}

#[gpui::test]
fn hiding_cancels_slow_reads_and_resumes_one_poll_before_reading_logs(cx: &mut TestAppContext) {
    let (preview, requests, cx) = fixture(cx);
    preview.update(cx, |pane, cx| pane.select("a".into(), true, cx));
    cx.run_until_parked();
    let Command::Query(Query::GetPreviewLogs(logs)) = requests.try_recv().unwrap() else {
        panic!("expected logs")
    };
    cx.background_executor.advance_clock(PREVIEW_REFRESH);
    cx.run_until_parked();
    let Command::Query(Query::ListPreviewServers(list)) = requests.try_recv().unwrap() else {
        panic!("expected poll")
    };
    preview.update(cx, |pane, cx| pane.set_visible(false, cx));
    cx.run_until_parked();
    assert!(list.reply.is_closed());
    assert!(logs.reply.is_closed());
    cx.background_executor.advance_clock(PREVIEW_REFRESH * 3);
    cx.run_until_parked();
    assert!(requests.is_empty());

    preview.update(cx, |pane, cx| {
        pane.set_visible(true, cx);
        pane.set_visible(true, cx);
    });
    cx.run_until_parked();
    respond(&requests, &["a", "b"]);
    cx.run_until_parked();
    let Command::Query(Query::GetPreviewLogs(next)) = requests.try_recv().unwrap() else {
        panic!("expected resumed logs")
    };
    assert_eq!(next.request.server_id, "a");
    assert!(next.request.errors_only);
    assert!(requests.is_empty());
}

#[gpui::test]
fn stopping_while_visible_does_not_restart_a_hidden_poll_on_completion(cx: &mut TestAppContext) {
    let (preview, requests, cx) = fixture(cx);
    preview.update(cx, |pane, cx| pane.stop("a".into(), cx));
    cx.run_until_parked();
    let Command::Query(Query::StopPreviewServer(stop)) = requests.try_recv().unwrap() else {
        panic!("expected stop")
    };
    preview.update(cx, |pane, cx| pane.set_visible(false, cx));
    cx.run_until_parked();
    stop.reply.try_send(Err("offline".into())).unwrap();
    cx.run_until_parked();
    assert!(requests.is_empty());
    preview.read_with(cx, |pane, _| {
        assert!(!pane.polling());
        assert_eq!(pane.stops["a"].error(), Some("offline"));
    });
}
