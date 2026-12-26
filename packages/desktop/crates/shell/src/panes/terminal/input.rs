use gpui::Keystroke;

// The sidecar caps an input frame at 64 KiB, including bracket markers.
pub(super) const INPUT_LIMIT: usize = 64 * 1024;

pub(super) fn paste(text: &str, bracketed: bool) -> Option<Vec<u8>> {
    let mut text = text;
    while let Some(line) = text.strip_suffix('\n') {
        text = line.strip_suffix('\r').unwrap_or(line);
    }
    if text.is_empty()
        || text.len() > INPUT_LIMIT
        || text
            .chars()
            .any(|c| c.is_control() && !(bracketed && matches!(c, '\r' | '\n' | '\t')))
    {
        return None;
    }
    let data = if bracketed {
        format!(
            "\x1b[200~{}\x1b[201~",
            text.replace("\r\n", "\r").replace('\n', "\r")
        )
    } else {
        text.to_owned()
    };
    (data.len() <= INPUT_LIMIT).then(|| data.into_bytes())
}

pub(super) fn cursor_sequence(letter: char, application: bool, modifier: u8) -> Vec<u8> {
    let prefix = if modifier > 1 {
        format!("[1;{modifier}")
    } else if application {
        "O".into()
    } else {
        "[".into()
    };
    format!("\x1b{prefix}{letter}").into_bytes()
}

pub(super) fn encode(key: &Keystroke, application_cursor: bool) -> Option<Vec<u8>> {
    let mods = key.modifiers;
    if mods.platform {
        return None;
    }
    let name = key.key.as_str();
    if mods.control && name.len() == 1 {
        let ascii = name.as_bytes()[0].to_ascii_uppercase();
        return match ascii {
            b'@'..=b'_' => Some(vec![ascii & 31]),
            b'3'..=b'7' => Some(vec![27 + ascii - b'3']),
            b'8' => Some(vec![127]),
            _ => None,
        };
    }
    let modifier = 1 + u8::from(mods.shift) + 2 * u8::from(mods.alt) + 4 * u8::from(mods.control);
    let tilde = |code: u8| {
        Some(
            if modifier > 1 {
                format!("\x1b[{code};{modifier}~")
            } else {
                format!("\x1b[{code}~")
            }
            .into_bytes(),
        )
    };
    let cursor = |letter, application| Some(cursor_sequence(letter, application, modifier));
    let sequence = match name {
        "enter" => "\r",
        "escape" => "\x1b",
        "backspace" if mods.control => "\x08",
        "backspace" => "\x7f",
        "tab" if mods.shift => "\x1b[Z",
        "tab" => "\t",
        "insert" if !mods.shift && !mods.control => return Some(b"\x1b[2~".to_vec()),
        "delete" => return tilde(3),
        "pageup" if mods.control => return tilde(5),
        "pagedown" if mods.control => return tilde(6),
        "pageup" => return Some(b"\x1b[5~".to_vec()),
        "pagedown" => return Some(b"\x1b[6~".to_vec()),
        "space" if mods.control => "\0",
        "space" => " ",
        "left" | "right" if modifier == 3 && cfg!(target_os = "macos") => {
            return Some(vec![27, if name == "left" { b'b' } else { b'f' }]);
        }
        "up" | "down" | "right" | "left" if modifier == 3 && !cfg!(target_os = "macos") => {
            let direction = match name {
                "up" => 'A',
                "down" => 'B',
                "right" => 'C',
                _ => 'D',
            };
            return Some(format!("\x1b[1;5{direction}").into_bytes());
        }
        "up" => return cursor('A', application_cursor),
        "down" => return cursor('B', application_cursor),
        "right" => return cursor('C', application_cursor),
        "left" => return cursor('D', application_cursor),
        "home" => return cursor('H', application_cursor),
        "end" => return cursor('F', application_cursor),
        "f1" => return cursor('P', true),
        "f2" => return cursor('Q', true),
        "f3" => return cursor('R', true),
        "f4" => return cursor('S', true),
        "f5" => return tilde(15),
        "f6" => return tilde(17),
        "f7" => return tilde(18),
        "f8" => return tilde(19),
        "f9" => return tilde(20),
        "f10" => return tilde(21),
        "f11" => return tilde(23),
        "f12" => return tilde(24),
        _ if mods.alt && name.chars().count() == 1 => name,
        _ => key
            .key_char
            .as_deref()
            .filter(|s| !s.is_empty() && !s.chars().any(char::is_control))?,
    };
    let mut bytes = Vec::with_capacity(sequence.len() + 1);
    if mods.alt {
        bytes.push(27);
    }
    bytes.extend_from_slice(sequence.as_bytes());
    Some(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn paste_never_submits_and_requires_bracketing_for_controls() {
        assert_eq!(paste("hello\n", false).unwrap(), b"hello");
        assert_eq!(paste("hello\r\n\r\n", false).unwrap(), b"hello");
        assert!(paste("one\ntwo", false).is_none());
        assert!(paste("foo\x1b[201~\r", true).is_none());
        assert!(paste(&"a".repeat(INPUT_LIMIT), true).is_none());
        assert_eq!(
            paste("one\ntwo\n", true).unwrap(),
            b"\x1b[200~one\rtwo\x1b[201~"
        );
    }

    #[test]
    fn arrow_mode_and_control_signals_are_distinct() {
        let arrow = Keystroke::parse("left").unwrap();
        assert_eq!(encode(&arrow, false).unwrap(), b"\x1b[D");
        assert_eq!(encode(&arrow, true).unwrap(), b"\x1bOD");
        assert_eq!(
            encode(&Keystroke::parse("ctrl-c").unwrap(), false).unwrap(),
            [3]
        );
    }

    #[test]
    fn xterm_function_keys_and_modified_editing_commands() {
        for (key, bytes) in [
            ("ctrl-backspace", "\x08"),
            ("ctrl-7", "\x1f"),
            ("ctrl-delete", "\x1b[3;5~"),
            ("ctrl-pageup", "\x1b[5;5~"),
            ("insert", "\x1b[2~"),
            ("f1", "\x1bOP"),
            ("shift-f3", "\x1b[1;2R"),
            ("ctrl-f5", "\x1b[15;5~"),
            ("f12", "\x1b[24~"),
            (
                "alt-left",
                if cfg!(target_os = "macos") {
                    "\x1bb"
                } else {
                    "\x1b[1;5D"
                },
            ),
        ] {
            assert_eq!(
                encode(&Keystroke::parse(key).unwrap(), false).unwrap(),
                bytes.as_bytes(),
                "{key}"
            );
        }
    }
}
