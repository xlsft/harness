use crate::replay::Replay;
use async_channel::{Receiver, Sender};
use gpui::VisualTestContext;
use harness_actions::{
    Command, Query,
    socket::{Frame, Host, Socket},
};
use harness_wire::harness::agent::v1::{
    AttachTerminalResponse, ListTerminalsResponse, ShowRequested, TerminalInfo,
    session_event::Event, show_requested::Kind,
};

pub fn show(app: &Replay, id: &str, cx: &mut VisualTestContext) {
    app.first_event(
        Event::ShowRequested(ShowRequested {
            tool_use_id: "agent-terminal".into(),
            kind: Kind::Terminal as i32,
            terminal_id: id.into(),
            ..Default::default()
        }),
        cx,
    );
}

pub fn list(app: &Replay, terminals: Vec<TerminalInfo>, cx: &mut VisualTestContext) {
    let Command::Query(Query::ListTerminals(list)) = app.commands.try_recv().unwrap() else {
        panic!("expected the terminal list");
    };
    assert_eq!(list.request.session_id, "chat");
    list.reply
        .try_send(Ok(ListTerminalsResponse { terminals }))
        .unwrap();
    cx.run_until_parked();
}

/// Replay one existing PTY and expose the two ends of its test socket.
pub fn attach(app: &Replay, cx: &mut VisualTestContext) -> (Sender<Frame>, Receiver<Frame>) {
    let tab = TerminalInfo {
        terminal_id: "term-test".into(),
        session_id: "chat".into(),
        title: "Demo".into(),
        cwd: "/demo".into(),
        cols: 80,
        rows: 24,
        running: true,
        ..Default::default()
    };
    list(app, vec![tab.clone()], cx);
    let Command::Query(Query::AttachTerminal(attach)) = app.commands.try_recv().unwrap() else {
        panic!("expected reattachment to an existing tab");
    };
    assert_eq!(attach.request.terminal_id, tab.terminal_id);
    attach
        .reply
        .try_send(Ok(AttachTerminalResponse {
            terminal: Some(tab),
            ticket: "one-use".into(),
        }))
        .unwrap();
    cx.run_until_parked();
    let Command::Socket(connect) = app.commands.try_recv().unwrap() else {
        panic!("expected the terminal socket");
    };
    assert!(matches!(connect.request.0, Host::Terminal));
    assert_eq!(connect.request.1, "one-use");
    let (outgoing, output) = async_channel::bounded(4);
    let (input, incoming) = async_channel::bounded(8);
    assert!(connect.reply.try_send(Ok(Socket { input, output })).is_ok());
    assert!(
        outgoing
            .try_send(Frame::Binary(b"hello\r\n".to_vec()))
            .is_ok()
    );
    cx.run_until_parked();
    (outgoing, incoming)
}
