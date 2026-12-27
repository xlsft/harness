//! Snapshot markers shared by the task sender and replayed user messages.

use regex::Regex;
use std::sync::LazyLock;

const PREFIX: &str = "[TaskOutput ";
const SEPARATOR: &str = "]\n";

fn valid(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

/// Encode the full, nonblank task output selected for sharing in chat.
pub fn message(id: &str, output: &str) -> Option<String> {
    (valid(id) && !output.trim().is_empty()).then(|| format!("{PREFIX}{id}{SEPARATOR}{output}"))
}

/// Borrow the task ID and unmodified output when the entire message is a task snapshot.
pub fn parse(text: &str) -> Option<(&str, &str)> {
    let (id, output) = text.strip_prefix(PREFIX)?.split_once(SEPARATOR)?;
    (valid(id) && !output.is_empty()).then_some((id, output))
}

// Older and backgrounded results may retain the terminal control sequences stripped
// by the current sidecar on foreground completion (packages/client/tools/ansi.go).
static TERMINAL_CODES: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"\x1b\[[0-9;:?<=>!]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()*+][0-9A-Za-z]|\x1b[=>78DEHMNOZc]").unwrap()
});

/// Strip terminal formatting and control sequences from recorded command output.
pub fn plain_text(body: String) -> String {
    if !body.contains('\x1b') {
        return body;
    }
    TERMINAL_CODES.replace_all(&body, "").into_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn output_drops_ansi_colors_links_and_cursor_controls() {
        let raw = "\x1b[32m✓\x1b[0m \x1b]8;;https://example.org\x07OK\x1b]8;;\x1b\\\x1b[2K";
        assert_eq!(plain_text(raw.into()), "✓ OK");
    }

    #[test]
    fn snapshots_preserve_indentation_line_endings_and_nested_markers() {
        let tail = "  λ\r\n[TaskOutput inner]\nline\n";
        let text = message("job_1-x", tail).unwrap();
        assert_eq!(text, format!("[TaskOutput job_1-x]\n{tail}"));
        assert_eq!(parse(&text), Some(("job_1-x", tail)));
        assert!(message("job", " \n").is_none());
    }

    #[test]
    fn malformed_markers_remain_ordinary_user_messages() {
        for id in ["", "bad id", "a.b", "ä", "abc]\nextra"] {
            assert!(message(id, "output").is_none());
        }
        for text in [
            "[TaskOutput job]\n",
            " [TaskOutput job]\ntext",
            "[TaskOutput job]\r\ntext",
            "[TaskOutput ä]\ntext",
            "[TaskOutput ]\ntext",
        ] {
            assert_eq!(parse(text), None);
        }
    }
}
