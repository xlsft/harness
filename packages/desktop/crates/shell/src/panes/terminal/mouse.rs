//! Xterm pointer reports are negotiated by the foreground application.
use gpui::{Modifiers, MouseButton, Pixels, Point};
use vt100::{MouseProtocolEncoding as Encoding, MouseProtocolMode as Mode, Screen};

use super::screen::LINE_HEIGHT;

pub(super) type Cell = (u16, u16);

pub(super) fn locate(screen: &Screen, offset: Point<Pixels>, width: Pixels) -> Cell {
    let (rows, cols) = screen.size();
    (
        ((f32::from(offset.y) / LINE_HEIGHT) as u16).min(rows.get() - 1),
        ((f32::from(offset.x) / f32::from(width)) as u16).min(cols.get() - 1),
    )
}

#[derive(Clone, Copy)]
pub(super) enum Action {
    Down(MouseButton),
    Up(MouseButton),
    Move(Option<MouseButton>),
    Wheel(isize),
}

#[derive(Default)]
pub(super) struct Pointer {
    last: Option<Cell>,
    pressed: Option<MouseButton>,
    remainder: f32,
}

impl Pointer {
    pub(super) fn holds(&self, button: MouseButton) -> bool {
        self.pressed == Some(button)
    }

    pub(super) fn scroll(&mut self, lines: f32) -> isize {
        self.remainder += lines;
        let steps = self.remainder.trunc();
        self.remainder -= steps;
        steps as isize
    }

    pub(super) fn report(
        &mut self,
        grid: &Screen,
        cell: Cell,
        action: Action,
        mods: Modifiers,
    ) -> Option<Vec<u8>> {
        let mode = grid.mouse_protocol_mode();
        // With no mouse reporting, xterm maps wheel ticks to cursor keys in an alternate buffer.
        if matches!(mode, Mode::None | Mode::Press)
            && grid.alternate_screen()
            && !mods.shift
            && let Action::Wheel(lines) = action
            && lines != 0
        {
            let key = super::input::cursor_sequence(
                if lines > 0 { 'A' } else { 'B' },
                grid.application_cursor(),
                1,
            );
            return Some(key.repeat(lines.unsigned_abs().min(usize::from(grid.size().0.get()))));
        }
        if mode == Mode::None {
            self.pressed = None;
            return None;
        }
        let button = |button| match button {
            MouseButton::Left => Some(0u8),
            MouseButton::Middle => Some(1),
            MouseButton::Right => Some(2),
            _ => None,
        };
        let mut code = match action {
            Action::Down(b) => {
                if mods.shift {
                    return None;
                }
                self.pressed = Some(b);
                button(b)?
            }
            Action::Up(b) => {
                if self.pressed.take() != Some(b) || mode == Mode::Press {
                    return None;
                }
                button(b)?
            }
            Action::Move(held) => {
                if self.last == Some(cell)
                    || (mode != Mode::AnyMotion && !(mode == Mode::ButtonMotion && held.is_some()))
                    || held != self.pressed
                    || (mods.shift && held.is_none())
                {
                    return None;
                }
                32 + held.map_or(3, |b| button(b).unwrap_or(3))
            }
            Action::Wheel(lines) => {
                if mods.shift || mode == Mode::Press || lines == 0 {
                    return None;
                }
                if lines > 0 { 64 } else { 65 }
            }
        };
        self.last = Some(cell);
        let encoding = grid.mouse_protocol_encoding();
        let release = matches!(action, Action::Up(_));
        if release && encoding != Encoding::Sgr {
            code = 3;
        }
        if mode != Mode::Press {
            code |= (u8::from(mods.alt) * 8) | (u8::from(mods.control) * 16);
        }
        let (row, col) = (cell.0 + 1, cell.1 + 1);
        let data = match encoding {
            Encoding::Sgr => {
                let end = if release { 'm' } else { 'M' };
                format!("\x1b[<{code};{col};{row}{end}").into_bytes()
            }
            Encoding::Utf8 => format!(
                "\x1b[M{}{}{}",
                char::from(code + 32),
                char::from_u32(u32::from(col) + 32)?,
                char::from_u32(u32::from(row) + 32)?
            )
            .into_bytes(),
            Encoding::Default => vec![
                27,
                b'[',
                b'M',
                code + 32,
                u8::try_from(col + 32).ok()?,
                u8::try_from(row + 32).ok()?,
            ],
        };
        // Xterm emits one pointer report per wheel event, independent of the scroll distance.
        Some(data)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mouse_tracking_is_opt_in_and_shift_selects_locally() {
        let mut parser = vt100::Parser::default();
        let mut pointer = Pointer::default();
        let left = MouseButton::Left;
        let down = Action::Down(left);
        let mods = Modifiers::default();
        assert!(
            pointer
                .report(parser.screen(), (0, 0), down, mods)
                .is_none()
        );
        parser.process(b"\x1b[?1002;1006h");
        let grid = parser.screen();
        assert!(
            pointer
                .report(
                    grid,
                    (0, 0),
                    down,
                    Modifiers {
                        shift: true,
                        ..mods
                    }
                )
                .is_none()
        );
        assert!(
            pointer
                .report(grid, (0, 0), Action::Up(left), mods)
                .is_none()
        );
        assert_eq!(
            pointer.report(grid, (2, 4), down, mods).unwrap(),
            b"\x1b[<0;5;3M"
        );
        let drag = Action::Move(Some(left));
        assert!(pointer.report(grid, (2, 4), drag, mods).is_none());
        assert_eq!(
            pointer.report(grid, (2, 5), drag, mods).unwrap(),
            b"\x1b[<32;6;3M"
        );
        assert_eq!(
            pointer
                .report(grid, (2, 5), Action::Up(left), mods)
                .unwrap(),
            b"\x1b[<0;6;3m"
        );
        assert!(
            pointer
                .report(grid, (2, 6), Action::Move(None), mods)
                .is_none()
        );
        assert_eq!(pointer.scroll(0.6), 0);
        let lines = pointer.scroll(1.5);
        assert_eq!(
            pointer
                .report(grid, (2, 6), Action::Wheel(lines), mods)
                .unwrap(),
            b"\x1b[<64;7;3M"
        );
    }

    #[test]
    fn legacy_reports_use_bytes_and_do_not_wrap_wide_columns() {
        let mut parser = vt100::Parser::default();
        parser.process(b"\x1b[?1003h");
        let mut pointer = Pointer::default();
        let motion = Action::Move(None);
        assert_eq!(
            pointer
                .report(parser.screen(), (0, 0), motion, Modifiers::default())
                .unwrap(),
            b"\x1b[MC!!"
        );
        assert!(
            pointer
                .report(parser.screen(), (0, 223), motion, Modifiers::default())
                .is_none()
        );
        parser.process(b"\x1b[?1005h");
        assert_eq!(
            pointer
                .report(parser.screen(), (0, 224), motion, Modifiers::default())
                .unwrap(),
            "\x1b[MCā!".as_bytes()
        );
    }

    #[test]
    fn wheel_navigates_only_when_an_alternate_screen_has_no_scrollback() {
        let mut parser = vt100::Parser::default();
        let mut pointer = Pointer::default();
        let scroll = |pointer: &mut Pointer, grid: &Screen, n| {
            pointer.report(grid, (0, 0), Action::Wheel(n), Modifiers::default())
        };
        assert!(scroll(&mut pointer, parser.screen(), 2).is_none());
        parser.process(b"\x1b[?1049h");
        assert_eq!(
            scroll(&mut pointer, parser.screen(), 2).unwrap(),
            b"\x1b[A\x1b[A"
        );
        parser.process(b"\x1b[?1h");
        assert_eq!(
            scroll(&mut pointer, parser.screen(), -1).unwrap(),
            b"\x1bOB"
        );
        parser.process(b"\x1b[?1049l");
        assert!(scroll(&mut pointer, parser.screen(), 2).is_none());
    }
}
