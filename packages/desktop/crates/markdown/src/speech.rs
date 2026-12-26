use harness_locales::tt;
use pulldown_cmark::{Event, Options, Parser, Tag, TagEnd};

/// Extract narration without link targets, image descriptions, HTML or fenced code.
pub fn speakable(markdown: &str) -> String {
    let mut text = String::new();
    let mut events = Parser::new_ext(
        markdown,
        Options::ENABLE_TABLES | Options::ENABLE_STRIKETHROUGH,
    );
    while let Some(event) = events.next() {
        match event {
            Event::Start(tag @ (Tag::CodeBlock(_) | Tag::Image { .. } | Tag::HtmlBlock)) => {
                let end = tag.to_end();
                if end == TagEnd::CodeBlock {
                    text.push(' ');
                    text.push_str(tt("speech.readAloud.codeBlock"));
                    text.push(' ');
                }
                // Nested image alt text can contain arbitrary inline Markdown.
                let mut depth = 1;
                for inner in events.by_ref() {
                    match inner {
                        Event::Start(nested) if nested.to_end() == end => depth += 1,
                        Event::End(close) if close == end => {
                            depth -= 1;
                            if depth == 0 {
                                break;
                            }
                        }
                        _ => {}
                    }
                }
            }
            Event::Text(value) | Event::Code(value) => text.push_str(&value),
            Event::End(TagEnd::TableCell) => text.push_str(", "),
            Event::End(
                TagEnd::Paragraph
                | TagEnd::Item
                | TagEnd::Heading(_)
                | TagEnd::TableRow
                | TagEnd::TableHead,
            )
            | Event::SoftBreak
            | Event::HardBreak
            | Event::Rule => text.push('\n'),
            _ => {}
        }
    }
    text.lines()
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn speaks_prose_and_inline_code_without_destinations_or_fenced_code() {
        let input = "# Heading\n\n- **Try** [this](https://example.com) and `ok`. ![skip](image.png)\n\n```rust\nprivate();\n```";
        assert_eq!(
            speakable(input),
            format!(
                "Heading\nTry this and ok.\n{}",
                tt("speech.readAloud.codeBlock")
            )
        );
        assert_eq!(
            speakable("<script>private()</script>\n\n![ignore](image.svg)"),
            ""
        );
    }
}
