//! The legacy client and the agent exchange line comments as plain user messages.

const HEADER: &str = "Review comment on your changes:\n\n";
const MULTIPLE: &str = "Review comments on your changes:\n\n";

/// Borrowed parts of one comment in a user message.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Comment<'a> {
    pub path: &'a str,
    pub line: u32,
    pub sign: char,
    pub code: &'a str,
    pub text: &'a str,
}

impl Comment<'_> {
    /// Format a single new comment or reply for the agent and transcript.
    pub fn message(&self) -> String {
        format!(
            "{HEADER}{}:{}\n```diff\n{}{}\n```\n{}",
            self.path,
            self.line,
            self.sign,
            self.code,
            self.text.trim()
        )
    }
}

fn item(text: &str) -> Option<Comment<'_>> {
    let (place, content) = text.split_once("\n```diff\n")?;
    let (path, line) = place.rsplit_once(':')?;
    if path.is_empty() || path.starts_with(char::is_whitespace) || path.contains('\n') {
        return None;
    }
    let (source, body) = content.split_once("\n```\n")?;
    if source.contains('\n') || !source.starts_with(['+', '-', ' ']) {
        return None;
    }
    Some(Comment {
        path,
        line: line.parse().ok()?,
        sign: source.chars().next()?,
        code: &source[1..],
        text: body,
    })
}

/// Parse complete review messages. Unrecognized input remains a normal user message.
pub fn parse(message: &str) -> Vec<Comment<'_>> {
    let Some(body) = message
        .strip_prefix(HEADER)
        .or_else(|| message.strip_prefix(MULTIPLE))
    else {
        return Vec::new();
    };
    let Some(mut current) = item(body) else {
        return Vec::new();
    };
    let mut comments = Vec::new();
    loop {
        let next = current.text.match_indices("\n\n").find_map(|(i, _)| {
            let candidate = &current.text[i + 2..];
            let (first, rest) = candidate.split_once('\n')?;
            if !first.contains(':') || !rest.starts_with("```diff\n") {
                return None;
            }
            Some((i, item(candidate)?))
        });
        let Some((end, following)) = next else {
            current.text = current.text.trim();
            comments.push(current);
            return comments;
        };
        current.text = current.text[..end].trim();
        comments.push(current);
        current = following;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn comments_preserve_paths_context_and_multiline_text() {
        let first = Comment {
            path: "src/a:b.rs",
            line: 42,
            sign: ' ',
            code: " let x = 1;",
            text: "First\n\nSecond",
        };
        let message = first.message();
        assert_eq!(parse(&message), [first]);
        let second = Comment {
            sign: '-',
            text: "Undo",
            ..first
        };
        let batch = format!(
            "{MULTIPLE}{}\n\n{}",
            &message[HEADER.len()..],
            &second.message()[HEADER.len()..]
        );
        assert_eq!(parse(&batch), [first, second]);
        assert!(parse(&message.replace("diff", "js")).is_empty());
        assert!(parse("Review comment on your changes:").is_empty());
    }
}
