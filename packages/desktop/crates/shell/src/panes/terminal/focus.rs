use super::stream::Tab;
use harness_actions::socket::Frame;

/// DECSET 1004 changes input reporting without changing any grid cells.
#[derive(Default)]
pub(super) struct Focus {
    reporting: bool,
    active: bool,
}

impl vt100::Callbacks for Focus {
    fn unhandled_csi(
        &mut self,
        _: &mut vt100::Screen,
        first: Option<u8>,
        second: Option<u8>,
        params: &[&[u16]],
        command: char,
    ) {
        if first == Some(b'?')
            && second.is_none()
            && matches!(command, 'h' | 'l')
            && params.contains(&&[1004][..])
        {
            self.reporting = command == 'h';
        }
    }
}

impl Tab {
    pub(super) fn report_focus(&mut self, active: bool) {
        let mode = self.parser.callbacks_mut();
        if mode.active == active {
            return;
        }
        mode.active = active;
        if mode.reporting
            && self.info.running
            && let Some(input) = &self.input
        {
            // Never queue focus transitions for a reconnected PTY or disturb local selection.
            let _ = input.try_send(Frame::Binary(
                if active { b"\x1b[I" } else { b"\x1b[O" }.to_vec(),
            ));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::agent::v1::TerminalInfo;
    #[test]
    fn focus_reports_are_opt_in_and_only_sent_on_transitions() {
        let mut tab = Tab::new(TerminalInfo {
            running: true,
            ..Default::default()
        });
        let (send, recv) = async_channel::bounded(4);
        tab.input = Some(send);
        tab.report_focus(true);
        assert!(recv.is_empty());
        tab.parser.process(b"\x1b[?10");
        tab.parser.process(b"04h");
        tab.report_focus(false);
        tab.report_focus(false);
        tab.report_focus(true);
        assert!(matches!(recv.try_recv(),Ok(Frame::Binary(data)) if data==b"\x1b[O"));
        assert!(matches!(recv.try_recv(),Ok(Frame::Binary(data)) if data==b"\x1b[I"));
        tab.parser.process(b"\x1b[?1004l");
        tab.report_focus(false);
        assert!(recv.is_empty());
    }
}
