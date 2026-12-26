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

pub(super) fn encode(key: &Keystroke, application_cursor: bool) -> Option<Vec<u8>> {
    let mods = key.modifiers;
    if mods.platform || mods.function {
        return None;
    }
    let name = key.key.as_str();
    if mods.control && name.len() == 1 {
        let ascii = name.as_bytes()[0].to_ascii_uppercase();
        return (b'@'..=b'_').contains(&ascii).then(|| vec![ascii & 31]);
    }
    let sequence = match name {
        "enter" => "\r",
        "escape" => "\x1b",
        "backspace" => "\x7f",
        "tab" if mods.shift => "\x1b[Z",
        "tab" => "\t",
        "delete" => "\x1b[3~",
        "pageup" => "\x1b[5~",
        "pagedown" => "\x1b[6~",
        "space" if mods.control => "\0",
        "space" => " ",
        "up" | "down" | "right" | "left" | "home" | "end" => {
            let letter = match name {
                "up" => 'A',
                "down" => 'B',
                "right" => 'C',
                "left" => 'D',
                "home" => 'H',
                _ => 'F',
            };
            let modifier =
                1 + u8::from(mods.shift) + 2 * u8::from(mods.alt) + 4 * u8::from(mods.control);
            let prefix = if modifier > 1 {
                format!("[1;{modifier}")
            } else if application_cursor {
                "O".into()
            } else {
                "[".into()
            };
            return Some(format!("\x1b{prefix}{letter}").into_bytes());
        }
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
}
