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
            self.0.clone()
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
        pane.stop("b".into(), cx);
        assert_eq!(pane.stops["b"].error(), None);
    });
    cx.run_until_parked();
    let Command::Query(Query::StopPreviewServer(retry)) = requests.try_recv().unwrap() else {
        panic!("expected retry")
    };
    assert_eq!(retry.request.server_id, "b");
    assert!(requests.is_empty());
}
