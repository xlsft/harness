use std::sync::Arc;

use gpui::{Context, Div, SharedString, div, prelude::*, px, relative};
use harness_locales::tt;
use harness_ui::{Theme, column, copy_button, icon, icon_button, row, tooltip};
use harness_wire::harness::{
    agent::v1::{SessionEvent, session_event::Event},
    llm::v1::{ContentBlock, content_block::Block},
};

use crate::{AppendDraft, Transcript, content::metadata, time::timestamp};

fn attachment(text: &str) -> Option<&str> {
    let (name, _) = text
        .strip_prefix("<file name=\"")?
        .strip_suffix("\n</file>")?
        .split_once("\">\n")?;
    (!name.contains('"')).then_some(name)
}

#[derive(Clone, Copy, PartialEq)]
enum Author {
    User,
    Assistant,
}

fn copy_source(parts: &[ContentBlock], author: Author) -> String {
    parts
        .iter()
        .filter_map(|part| {
            let Block::Text(text) = part.block.as_ref()? else {
                return None;
            };
            if text.object.is_some() || (author == Author::User && attachment(&text.text).is_some())
            {
                return None;
            }
            Some(text.text.as_str())
        })
        .collect::<Vec<_>>()
        .join("\n")
}

fn quote(source: &str) -> String {
    let mut text = source
        .split('\n')
        .map(|line| format!("> {line}"))
        .collect::<Vec<_>>()
        .join("\n");
    text.push_str("\n\n");
    text
}

/// Right-aligned author content shared by the main transcript and side conversations.
pub fn user_bubble(theme: Theme) -> Div {
    column()
        .max_w(relative(0.78))
        .gap(px(7.))
        .line_height(px(20.))
        .text_color(theme.strong)
        .bg(theme.hover)
        .border_1()
        .border_color(theme.line)
        .px(px(12.))
        .py(px(9.))
}

impl Transcript {
    pub(super) fn message(
        &self,
        index: usize,
        frame: &SessionEvent,
        writable: bool,
        theme: Theme,
        window: &mut gpui::Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let (author, parts) = match frame.event.as_ref() {
            Some(Event::UserMessage(user)) => (Author::User, &user.content),
            Some(Event::AssistantMessage(assistant)) => (Author::Assistant, &assistant.content),
            _ => return div(),
        };
        let mut body = match author {
            Author::User => user_bubble(theme),
            Author::Assistant => column().w_full().gap(px(10.)),
        };
        let mut previews = harness_ui::Previews::default();
        for (part_index, part) in parts.iter().enumerate() {
            body = match part.block.as_ref() {
                Some(Block::Text(text)) if text.object.is_some() => body.child(tt("Attachment")),
                Some(Block::Text(text)) if author == Author::Assistant => body.child(
                    harness_markdown::blocks(("markdown", part_index), &text.text, &theme),
                ),
                Some(Block::Text(text)) => {
                    body.child(attachment(&text.text).unwrap_or(&text.text).to_owned())
                }
                Some(Block::Thinking(thought)) if !thought.thinking.is_empty() => {
                    body.child(self.thought(index, part_index, &thought.thinking, false, theme, cx))
                }
                Some(Block::Image(image)) => body.child(previews.render(
                    index,
                    &image.media_type,
                    &image.data,
                    theme,
                    window,
                    cx,
                )),
                Some(Block::Document(document)) if !document.title.is_empty() => {
                    body.child(document.title.clone())
                }
                Some(Block::Document(_)) => body.child(tt("Document")),
                _ => body,
            };
        }
        let source: Arc<str> = copy_source(parts, author).into();
        let empty = source.trim().is_empty();
        let mut footer = row()
            .gap(px(4.))
            .text_size(px(11.))
            .line_height(px(16.))
            .text_color(theme.muted);
        if author == Author::User {
            footer = footer
                .child(
                    row()
                        .id("read")
                        .tooltip(tooltip(tt("Read")))
                        .child(icon("check", 12., theme.accent))
                        .child(div().ml(px(-7.)).child(icon("check", 12., theme.accent))),
                )
                .child(timestamp(index, &frame.timestamp));
        } else {
            let plain = source.clone();
            footer = footer.child(
                copy_button(
                    "plain",
                    "clipboard",
                    if empty {
                        tt("No text to copy")
                    } else {
                        tt("Copy text")
                    },
                    theme,
                    move || harness_markdown::plain_text(&plain, &theme),
                )
                .disabled(empty),
            );
        }
        let (glyph, label) = match author {
            Author::User => ("copy", tt("Copy message")),
            Author::Assistant => ("md", tt("Copy Markdown")),
        };
        let raw = source.clone();
        footer = footer.child(
            copy_button(
                "source",
                glyph,
                if empty { tt("No text to copy") } else { label },
                theme,
                move || raw.to_string(),
            )
            .disabled(empty),
        );
        if writable && !empty {
            let (glyph, label) = match author {
                Author::User => ("edit", tt("Edit in composer")),
                Author::Assistant => ("quote", tt("Reply")),
            };
            let log = self.log_id.clone();
            let session = self.session.as_ref().map(Arc::downgrade);
            footer = footer.child(
                icon_button("draft", glyph, label, theme)
                    .size(14.)
                    .hit_size(26.)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        let Some(active) = this.session.as_ref() else {
                            return;
                        };
                        if !session
                            .as_ref()
                            .is_some_and(|old| old.ptr_eq(&Arc::downgrade(active)))
                        {
                            return;
                        }
                        if !active
                            .read()
                            .is_ok_and(|current| current.log_id() == log && current.writable())
                        {
                            return;
                        }
                        let text = match author {
                            Author::User => source.to_string(),
                            Author::Assistant => quote(&source),
                        };
                        cx.emit(AppendDraft { text });
                    })),
            );
        }
        if let Some(Event::AssistantMessage(assistant)) = frame.event.as_ref() {
            footer = footer
                .w_full()
                .child(div().flex_1())
                .child(div().min_w_0().truncate().child(metadata(assistant)));
        }
        div().child(
            column()
                .id((
                    SharedString::from(format!("message-{}", self.log_id)),
                    index,
                ))
                .w_full()
                .gap(px(4.))
                .when(author == Author::User, |view| view.items_end())
                .child(body)
                .child(footer),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::llm::v1::TextBlock;
    fn text(source: &str) -> ContentBlock {
        ContentBlock {
            block: Some(Block::Text(TextBlock {
                text: source.to_owned(),
                ..Default::default()
            })),
        }
    }

    #[test]
    fn reply_quotes_every_line_without_submitting() {
        assert_eq!(quote("alpha\n\nbeta"), "> alpha\n> \n> beta\n\n");
    }

    #[test]
    fn only_authored_text_is_copied_without_losing_markdown() {
        let parts = [
            text("**Hello**"),
            ContentBlock {
                block: Some(Block::Thinking(Default::default())),
            },
            ContentBlock {
                block: Some(Block::Text(TextBlock {
                    text: "Object reference".into(),
                    object: Some(Default::default()),
                    ..Default::default()
                })),
            },
            text("  _emphasis_"),
        ];
        assert_eq!(
            copy_source(&parts, Author::Assistant),
            "**Hello**\n  _emphasis_"
        );
    }

    #[test]
    fn attachments_alone_cannot_overwrite_the_clipboard() {
        let parts = [
            text("<file name=\"report.txt\">\nprivate\n</file>"),
            ContentBlock {
                block: Some(Block::Document(Default::default())),
            },
            ContentBlock {
                block: Some(Block::Image(Default::default())),
            },
        ];
        assert!(copy_source(&parts, Author::User).is_empty());
        assert_eq!(attachment("<file name=\"a\">\n\n</file>"), Some("a"));
        assert_eq!(attachment("<file name=\"a\">\nnot closed"), None);
    }
}
