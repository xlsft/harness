use crate::{Submit, TextInput};
use gpui::{Action, App, ClipboardItem, Context, KeyBinding, Window, point};

pub(super) const CONTEXT: &str = "HarnessInput";

#[derive(Clone, Copy, PartialEq, Action)]
#[action(namespace = harness_input, no_json)]
pub(super) enum Edit {
    Move(Direction, bool),
    Delete(bool),
    Undo,
    Redo,
    SelectAll,
    Copy,
    Cut,
    Paste,
    Submit,
    Newline,
}

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Direction {
    WordLeft,
    WordRight,
    Left,
    Right,
    Up,
    Down,
    Home,
    End,
}

/// Register field-scoped shortcuts once at application startup.
pub fn init(cx: &mut App) {
    use Direction::*;
    let primary = if cfg!(target_os = "macos") {
        "cmd"
    } else {
        "ctrl"
    };
    let word = if cfg!(target_os = "macos") {
        "alt"
    } else {
        "ctrl"
    };
    let binding = |key: &str, action| KeyBinding::new(key, action, Some(CONTEXT));
    cx.bind_keys([
        binding("enter", Edit::Submit),
        binding(&format!("{primary}-enter"), Edit::Submit),
        binding(&format!("{primary}-z"), Edit::Undo),
        binding(&format!("{primary}-shift-z"), Edit::Redo),
        binding("shift-enter", Edit::Newline),
        binding("backspace", Edit::Delete(false)),
        binding("delete", Edit::Delete(true)),
        binding(&format!("{primary}-a"), Edit::SelectAll),
        binding(&format!("{primary}-c"), Edit::Copy),
        binding(&format!("{primary}-x"), Edit::Cut),
        binding(&format!("{primary}-v"), Edit::Paste),
    ]);
    if !cfg!(target_os = "macos") {
        cx.bind_keys([binding("ctrl-y", Edit::Redo)]);
    }
    for (key, direction) in [
        (format!("{word}-left").as_str(), WordLeft),
        (format!("{word}-right").as_str(), WordRight),
        ("left", Left),
        ("right", Right),
        ("down", Down),
        ("up", Up),
        ("home", Home),
        ("end", End),
    ] {
        cx.bind_keys([
            binding(key, Edit::Move(direction, false)),
            binding(&format!("shift-{key}"), Edit::Move(direction, true)),
        ]);
    }
}

impl TextInput {
    pub(super) fn edit(&mut self, action: &Edit, _: &mut Window, cx: &mut Context<Self>) {
        if self.buffer.marked.is_some() {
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
            Edit::Move(direction, extend) => {
                self.buffer
                    .select(self.destination(*direction, *extend), *extend);
                return self.reveal_caret(cx);
            }
            Edit::SelectAll => {
                self.buffer.anchor = 0;
                self.buffer.select(self.value().len(), true);
                return self.reveal_caret(cx);
            }
            Edit::Copy | Edit::Cut => {
                let range = self.buffer.selection();
                if range.is_empty() {
                    return;
                }
                cx.write_to_clipboard(ClipboardItem::new_string(self.value()[range].to_owned()));
                if *action == Edit::Copy {
                    return;
                }
                self.buffer.replace(None, "");
            }
            Edit::Paste => {
                let Some(text) = cx.read_from_clipboard().and_then(|item| item.text()) else {
                    return;
                };
                self.buffer.replace(None, &self.normalize(&text));
            }
            Edit::Delete(forward) => self.buffer.delete(*forward),
            Edit::Submit => return cx.emit(Submit),
            Edit::Newline => {
                if !self.multiline {
                    return;
                }
                self.buffer.replace(None, "\n");
            }
        }
        self.changed(cx);
    }

    fn destination(&self, direction: Direction, extend: bool) -> usize {
        use Direction::*;
        let head = self.buffer.head;
        let selection = self.buffer.selection();
        match direction {
            WordLeft | WordRight => self.buffer.word(direction == WordRight),
            Left if !extend && !selection.is_empty() => selection.start,
            Right if !extend && !selection.is_empty() => selection.end,
            Left | Right => self.buffer.adjacent(direction == Right),
            Home => self.value()[..head].rfind('\n').map_or(0, |i| i + 1),
            End => self.value()[head..]
                .find('\n')
                .map_or(self.value().len(), |i| head + i),
            Up | Down => {
                let Some(layout) = self.layout.as_ref() else {
                    return head;
                };
                let Some(caret) = layout.position_for_index(head) else {
                    return head;
                };
                let delta = if direction == Up { -0.5 } else { 1.5 };
                self.index(point(caret.x, caret.y + layout.line_height() * delta))
            }
        }
    }
}
