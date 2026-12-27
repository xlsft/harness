use super::Terminal;
use async_channel::Sender;
use gpui::{Context, Task, Timer};
use harness_actions::{
    Service,
    socket::{Frame, Host, Socket, retry_delay},
};
use harness_locales::tt;
use harness_wire::harness::agent::v1::{AttachTerminalRequest, TerminalInfo};
use serde_json::{Value, json};
use std::num::NonZeroU16;
use vt100::Parser;

const TERMINAL_HISTORY: usize = 10_000;

// Keep the grid bounded even for a malformed resize message.
pub(super) fn size(rows: u32, cols: u32) -> (NonZeroU16, NonZeroU16) {
    let axis = |value: u32| NonZeroU16::new(value.clamp(1, 512) as u16).unwrap();
    (axis(rows), axis(cols))
}

pub(super) struct Tab {
    pub(super) hovered: Option<super::link::Link>,
    pub(super) pressed: Option<super::link::Link>,
    pub(super) pointer: super::mouse::Pointer,
    pub(super) selection: super::selection::Selection,
    pub(super) origin: gpui::Point<gpui::Pixels>,
    pub(super) info: TerminalInfo,
    pub(super) parser: Parser<super::focus::Focus>,
    pub(super) notice: Option<String>,
    pub(super) failed: bool,
    pub(super) input: Option<Sender<Frame>>,
    pending: Vec<u8>,
    fitted: Option<(NonZeroU16, NonZeroU16)>,
    task: Option<Task<()>>,
}

impl Tab {
    pub(super) fn new(info: TerminalInfo) -> Self {
        let (rows, cols) = size(info.rows, info.cols);
        Self {
            info,
            hovered: None,
            pressed: None,
            pointer: Default::default(),
            selection: Default::default(),
            origin: Default::default(),
            parser: Parser::new_with_callbacks(rows, cols, TERMINAL_HISTORY, Default::default()),
            notice: None,
            failed: false,
            input: None,
            pending: Vec::new(),
            fitted: None,
            task: None,
        }
    }

    pub(super) fn attach(
        &mut self,
        service: Service,
        ticket: Option<String>,
        cx: &mut Context<Terminal>,
    ) {
        let id = self.info.terminal_id.clone();
        let session_id = self.info.session_id.clone();
        self.failed = false;
        self.notice = None;
        self.task = Some(cx.spawn(async move |owner, cx| {
            let mut ticket = ticket;
            let mut attempt = 0;
            loop {
                let socket = open(&service, &id, &session_id, ticket.take()).await;
                let error = match socket {
                    Ok(Socket { input, output }) => {
                        attempt = 0;
                        if !owner
                            .update(cx, |pane, cx| {
                                let Some(tab) = pane.find(&id) else {
                                    return false;
                                };
                                tab.reset(input);
                                cx.notify();
                                true
                            })
                            .unwrap_or(false)
                        {
                            return;
                        }
                        while let Ok(frame) = output.recv().await {
                            if !owner
                                .update(cx, |pane, cx| {
                                    let Some(tab) = pane.find(&id) else {
                                        return false;
                                    };
                                    let live = tab.receive(frame);
                                    cx.notify();
                                    live
                                })
                                .unwrap_or(false)
                            {
                                return;
                            }
                        }
                        tt("connection.error.closed").to_owned()
                    }
                    Err(error) => error,
                };
                let delay = retry_delay(attempt);
                if owner
                    .update(cx, |pane, cx| {
                        if let Some(tab) = pane.find(&id) {
                            tab.input = None;
                            if delay.is_none() {
                                tab.failed = true;
                                tab.pending.clear();
                                tab.notice = Some(error);
                            }
                            cx.notify();
                        }
                    })
                    .is_err()
                {
                    return;
                }
                let Some(delay) = delay else {
                    return;
                };
                attempt += 1;
                Timer::after(delay).await;
            }
        }));
    }

    fn reset(&mut self, input: Sender<Frame>) {
        let (rows, cols) = self.parser.screen().size();
        // Each attachment replays recent PTY data, so discard the old grid first.
        self.clear_selection();
        self.pointer = Default::default();
        self.parser = Parser::new_with_callbacks(rows, cols, TERMINAL_HISTORY, Default::default());
        self.input = Some(input);
        self.notice = None;
        if let Some((rows, cols)) = self.fitted.take() {
            self.fit(rows, cols);
        }
        if !self.pending.is_empty() {
            let bytes = std::mem::take(&mut self.pending);
            self.write(bytes);
        }
    }

    pub(super) fn clear_selection(&mut self) {
        self.selection = Default::default();
        self.hovered = None;
        self.pressed = None;
    }

    pub(super) fn fit(&mut self, rows: NonZeroU16, cols: NonZeroU16) {
        if self.fitted == Some((rows, cols)) {
            return;
        }
        self.clear_selection();
        self.parser.set_size(rows, cols);
        if let Some(sender) = &self.input {
            // The socket viewer owns its own size. The unary resize affects every viewer.
            let message = json!({"type":"resize", "cols":cols.get(), "rows":rows.get()});
            if sender.try_send(Frame::Text(message.to_string())).is_err() {
                self.notice = Some(tt("terminal.error.notReady").into());
                return;
            }
        }
        self.fitted = Some((rows, cols));
    }

    pub(super) fn write(&mut self, bytes: Vec<u8>) {
        if self.failed || !self.info.running {
            return;
        }
        self.clear_selection();
        self.parser.screen_mut().set_scrollback(0);
        if let Some(sender) = &self.input {
            if sender.try_send(Frame::Binary(bytes)).is_ok() {
                return;
            }
        } else if self.pending.len() + bytes.len() <= super::input::INPUT_LIMIT {
            self.pending.extend(bytes);
            return;
        }
        self.notice = Some(tt("terminal.error.notReady").into());
    }

    fn receive(&mut self, frame: Frame) -> bool {
        match frame {
            Frame::Binary(data) => {
                self.hovered = None;
                self.pressed = None;
                self.parser.process(&data);
            }
            Frame::Text(message) => {
                let Ok(control) = serde_json::from_str::<Value>(&message) else {
                    return true;
                };
                match control["type"].as_str() {
                    Some("skipped") => self.notice = Some(tt("terminal.error.outputLoss").into()),
                    Some("exit") => {
                        self.info.exit_code = Some(
                            control["code"]
                                .as_i64()
                                .and_then(|n| i32::try_from(n).ok())
                                .unwrap_or_default(),
                        );
                        self.info.running = false;
                        self.input = None;
                        return false;
                    }
                    Some("resize") => {
                        let axis = |name: &str| {
                            control[name]
                                .as_u64()
                                .and_then(|n| u32::try_from(n).ok())
                                .filter(|n| *n > 0)
                        };
                        if let (Some(rows), Some(cols)) = (axis("rows"), axis("cols")) {
                            let (rows, cols) = size(rows, cols);
                            self.clear_selection();
                            self.parser.set_size(rows, cols);
                        }
                    }
                    _ => {}
                }
            }
        }
        true
    }
}

async fn open(
    service: &Service,
    id: &str,
    session_id: &str,
    ticket: Option<String>,
) -> Result<Socket, String> {
    let ticket = match ticket.filter(|t| !t.is_empty()) {
        Some(ticket) => ticket,
        None => {
            let response = service
                .attach_terminal(AttachTerminalRequest {
                    terminal_id: id.into(),
                })
                .await?;
            if !response
                .terminal
                .is_some_and(|t| t.terminal_id == id && t.session_id == session_id)
            {
                return Err(tt("terminal.error.tabEnded").into());
            }
            response.ticket
        }
    };
    service.socket(Host::Terminal, ticket).await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconnect_replaces_replay_and_flushes_only_unsent_input_after_resize() {
        let mut tab = Tab::new(TerminalInfo {
            rows: 4,
            cols: 32,
            running: true,
            ..Default::default()
        });
        let (tx, rx) = async_channel::bounded(4);
        tab.receive(Frame::Binary(b"old output".to_vec()));
        tab.fit(NonZeroU16::new(5).unwrap(), NonZeroU16::new(48).unwrap());
        tab.write(b"x".to_vec());
        tab.reset(tx);
        assert!(matches!(rx.try_recv(), Ok(Frame::Text(_))));
        assert!(matches!(rx.try_recv(), Ok(Frame::Binary(bytes)) if bytes == b"x"));
        assert!(tab.receive(Frame::Binary(b"new output".to_vec())));
        assert_eq!(tab.parser.screen().contents(), "new output");
        assert!(!tab.receive(Frame::Text(r#"{"type":"exit","code":9}"#.into())));
        assert_eq!(tab.info.exit_code, Some(9));
        tab.write(b"y".to_vec());
        assert!(tab.pending.is_empty());
    }
}
