use crate::{Pasted, Submit, TextInput};
use gpui::{Action, App, ClipboardEntry, ClipboardItem, Context, KeyBinding, Window, point};

pub(super) const CONTEXT: &str = "HarnessInput";
pub(super) const MODIFIED_SUBMIT: &str = "HarnessInput ModifierSubmit";

/// Native menu and shortcut actions routed to the focused text field.
#[derive(Clone, Copy, PartialEq, Action)]
#[action(namespace = harness_input, no_json)]
pub enum Edit {
    Undo,
    Redo,
    SelectAll,
    Copy,
    Cut,
    Paste,
}

/// Field-scoped keyboard intent, capturable by an enclosing completion list.
#[derive(Clone, Copy, PartialEq, Action)]
#[action(namespace = harness_input, no_json)]
pub enum Key {
    Move(Direction, bool),
    Delete(Direction),
    Submit,
    Newline,
}

/// Caret or deletion target relative to the active selection.
#[derive(Clone, Copy, PartialEq)]
pub enum Direction {
    WordLeft,
    WordRight,
    Left,
    Right,
    Up,
    Down,
    Home,
    End,
    StartOfText,
    EndOfText,
}

/// Register field-scoped shortcuts once at application startup.
pub fn init(cx: &mut App) {
    use Direction::*;
    let (primary, word) = if cfg!(target_os = "macos") {
        ("cmd", "alt")
    } else {
        ("ctrl", "ctrl")
    };
    let binding = |key: &str, action| KeyBinding::new(key, action, Some(CONTEXT));
    let edit =
        |key: &str, action| KeyBinding::new(&format!("{primary}-{key}"), action, Some(CONTEXT));
    cx.bind_keys([
        edit("z", Edit::Undo),
        edit("shift-z", Edit::Redo),
        edit("a", Edit::SelectAll),
        edit("c", Edit::Copy),
        edit("x", Edit::Cut),
        edit("v", Edit::Paste),
        KeyBinding::new(
            "enter",
            Key::Submit,
            Some("HarnessInput && !ModifierSubmit"),
        ),
        KeyBinding::new(
            "enter",
            Key::Newline,
            Some("HarnessInput && ModifierSubmit"),
        ),
        binding(&format!("{primary}-enter"), Key::Submit),
        binding("shift-enter", Key::Newline),
        binding("backspace", Key::Delete(Left)),
        binding("delete", Key::Delete(Right)),
        binding(&format!("{word}-backspace"), Key::Delete(WordLeft)),
        binding(&format!("{word}-delete"), Key::Delete(WordRight)),
    ]);
    let mut movement = |key: &str, direction| {
        cx.bind_keys([
            binding(key, Key::Move(direction, false)),
            binding(&format!("shift-{key}"), Key::Move(direction, true)),
        ]);
    };
    movement(&format!("{word}-left"), WordLeft);
    movement(&format!("{word}-right"), WordRight);
    movement("left", Left);
    movement("right", Right);
    movement("up", Up);
    movement("down", Down);
    movement("home", Home);
    movement("end", End);
    if cfg!(target_os = "macos") {
        movement("cmd-left", Home);
        movement("cmd-right", End);
        movement("cmd-up", StartOfText);
        movement("cmd-down", EndOfText);
        movement("ctrl-a", Home);
        movement("ctrl-e", End);
        movement("ctrl-b", Left);
        movement("ctrl-f", Right);
        movement("ctrl-p", Up);
        movement("ctrl-n", Down);
        cx.bind_keys([
            binding("cmd-backspace", Key::Delete(Home)),
            binding("cmd-delete", Key::Delete(End)),
            binding("ctrl-h", Key::Delete(Left)),
            binding("ctrl-d", Key::Delete(Right)),
        ]);
    } else {
        movement("ctrl-home", StartOfText);
        movement("ctrl-end", EndOfText);
        cx.bind_keys([edit("y", Edit::Redo)]);
    }
}

impl TextInput {
    pub(super) fn edit(&mut self, action: &Edit, _: &mut Window, cx: &mut Context<Self>) {
        if self.composing() {
            return;
        }
        match action {
            Edit::Undo => {
                if !self.buffer.undo() {
                    return;
                }
            }
            Edit::Redo => {
                if !self.buffer.redo() {
                    return;
                }
            }
            Edit::SelectAll => {
                self.buffer.anchor = 0;
                self.buffer.select(self.value().len(), true);
                return self.moved(cx);
            }
            Edit::Copy | Edit::Cut => {
                let range = self.buffer.selection();
                if self.masked || range.is_empty() {
                    return;
                }
                cx.write_to_clipboard(ClipboardItem::new_string(self.value()[range].to_owned()));
                if *action == Edit::Copy {
                    return;
                }
                self.buffer.replace(None, "");
            }
            Edit::Paste => {
                let Some(item) = cx.read_from_clipboard() else {
                    return;
                };
                if item
                    .entries()
                    .iter()
                    .any(|e| matches!(e, ClipboardEntry::Image(_)))
                {
                    return cx.emit(Pasted(item));
                }
                let Some(text) = item.text().filter(|s| !s.is_empty()) else {
                    return;
                };
                self.buffer.replace(None, &self.normalize(&text));
            }
        }
        self.changed(cx);
    }

    pub(super) fn key(&mut self, action: &Key, _: &mut Window, cx: &mut Context<Self>) {
        if self.composing() {
            return;
        }
        match *action {
            Key::Submit | Key::Move(Direction::Up | Direction::Down, false) if self.menu_search => {
                return cx.propagate();
            }
            Key::Move(direction, extend) => {
                let target = self.destination(direction, extend);
                self.buffer.select(target, extend);
                let preferred_x = self.preferred_x;
                self.moved(cx);
                if matches!(direction, Direction::Up | Direction::Down) {
                    self.preferred_x = preferred_x;
                }
                return;
            }
            Key::Delete(direction) => {
                let target = self.destination(direction, false);
                if !self.buffer.delete_to(target) {
                    return;
                }
            }
            Key::Submit => return cx.emit(Submit),
            Key::Newline => {
                if !self.multiline {
                    return;
                }
                self.buffer.replace(None, "\n");
            }
        }
        self.changed(cx);
    }

    fn destination(&mut self, direction: Direction, extend: bool) -> usize {
        use Direction::*;
        let head = self.buffer.head;
        let selection = self.buffer.selection();
        match direction {
            WordLeft | WordRight => self.buffer.word(direction == WordRight),
            Left if !extend && !selection.is_empty() => selection.start,
            Right if !extend && !selection.is_empty() => selection.end,
            Left | Right => self.buffer.adjacent(direction == Right),
            Home => self.buffer.line(head).start,
            End => self.buffer.line(head).end,
            StartOfText => 0,
            EndOfText => self.value().len(),
            Up | Down => {
                let Some(layout) = self.layout.as_ref() else {
                    return head;
                };
                let Some(caret) = layout.position_for_index(self.display_index(head)) else {
                    return head;
                };
                let delta = if direction == Up { -0.5 } else { 1.5 };
                // Keep the requested horizontal position across short and empty lines.
                let x = *self
                    .preferred_x
                    .get_or_insert(caret.x - layout.bounds().left());
                self.index(point(
                    layout.bounds().left() + x,
                    caret.y + layout.line_height() * delta,
                ))
            }
        }
    }
}
