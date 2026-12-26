use std::{collections::BTreeMap, time::Duration};

use gpui::{ClipboardItem, Context, Div, Rgba, Timer, div, prelude::*, px, relative};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, column, icon, icon_button, row};
use harness_wire::harness::{
    agent::v1::{AssistantMessage, notice, session_event::Event, turn_finished},
    llm::v1::{ContentBlock, content_block::Block},
};

use crate::Transcript;

const COPY_FEEDBACK: Duration = Duration::from_secs(2);

fn notice_line(name: &'static str, color: Rgba, text: impl Into<gpui::SharedString>) -> Div {
    row()
        .items_start()
        .gap(px(8.))
        .text_size(px(12.))
        .line_height(px(18.))
        .text_color(color)
        .child(div().flex_none().pt(px(2.)).child(icon(name, 14., color)))
        .child(div().flex_1().min_w_0().child(text.into()))
}

pub(super) fn warning(text: String, theme: Theme) -> Div {
    notice_line("alert", theme.warn, text)
}

fn markdown(text: &str, theme: Theme) -> Div {
    column()
        .w_full()
        .gap(px(10.))
        .children(harness_markdown::paragraphs(text, &theme))
}

fn tokens(count: i64) -> String {
    let (scale, suffix) = match count {
        ..1000 => return count.to_string(),
        1000..10_000 => (100, 'k'),
        10_000..1_000_000 => return format!("{}k", (count + 500) / 1000),
        _ => (100_000, 'M'),
    };
    let tenths = count.saturating_add(scale / 2) / scale;
    if tenths % 10 == 0 {
        return format!("{}{suffix}", tenths / 10);
    }
    format!("{}.{}{suffix}", tenths / 10, tenths % 10)
}

fn metadata(message: &AssistantMessage) -> String {
    let mut label = message.model.clone();
    if let Some(usage) = &message.usage {
        let input = usage
            .input_tokens
            .saturating_add(usage.cache_read_input_tokens)
            .saturating_add(usage.cache_creation_input_tokens);
        if input != 0 || usage.output_tokens != 0 {
            if !label.is_empty() {
                label.push_str(" · ");
            }
            label.push_str(&format_tt(
                "{0} in · {1} out",
                &[&tokens(input), &tokens(usage.output_tokens)],
            ));
        }
    }
    label
}

fn message(title: &'static str, theme: Theme) -> Div {
    column()
        .w_full()
        .gap_1()
        .child(div().text_xs().text_color(theme.muted).child(title))
}

#[derive(Clone, Copy, PartialEq)]
enum Author {
    User,
    Assistant,
}

fn attachment(text: &str) -> Option<&str> {
    let (name, _) = text
        .strip_prefix("<file name=\"")?
        .strip_suffix("\n</file>")?
        .split_once("\">\n")?;
    (!name.contains('"')).then_some(name)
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

impl Transcript {
    fn copy(&mut self, index: usize, text: &str, cx: &mut Context<Self>) {
        cx.write_to_clipboard(ClipboardItem::new_string(text.to_owned()));
        self.copied = Some((
            index,
            cx.spawn(async move |view, cx| {
                Timer::after(COPY_FEEDBACK).await;
                let _ = view.update(cx, |this, cx| {
                    this.copied = None;
                    cx.notify();
                });
            }),
        ));
        cx.notify();
    }

    fn blocks(
        &self,
        index: usize,
        author: Author,
        parts: &[ContentBlock],
        metadata: String,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let source = copy_source(parts, author);
        let empty = source.trim().is_empty();
        let copied = self.copied.as_ref().is_some_and(|(i, _)| *i == index);
        let (glyph, label) = if empty {
            ("clipboard", tt("No text to copy"))
        } else if copied {
            ("check", tt("Copied"))
        } else {
            ("clipboard", tt("Copy message"))
        };
        let mut view = column().gap(px(10.)).map(|view| match author {
            Author::User => view
                .max_w(relative(0.78))
                .text_color(theme.strong)
                .bg(theme.hover)
                .border_1()
                .border_color(theme.line)
                .px(px(12.))
                .py(px(9.)),
            Author::Assistant => view.w_full(),
        });
        for part in parts {
            view = match part.block.as_ref() {
                Some(Block::Text(text)) if text.object.is_some() => view.child(tt("Attachment")),
                Some(Block::Text(text)) if author == Author::Assistant => {
                    view.child(markdown(&text.text, theme))
                }
                Some(Block::Text(text)) => {
                    view.child(attachment(&text.text).unwrap_or(&text.text).to_owned())
                }
                Some(Block::Thinking(thinking)) => view.child(
                    div()
                        .text_color(theme.muted)
                        .child(thinking.thinking.clone()),
                ),
                Some(Block::Image(_)) => view.child(tt("Image")),
                Some(Block::Document(document)) if !document.title.is_empty() => {
                    view.child(document.title.clone())
                }
                Some(Block::Document(_)) => view.child(tt("Document")),
                _ => view,
            };
        }
        let copy = icon_button(("copy", index), glyph, label, theme)
            .size(14.)
            .hit_size(26.)
            .disabled(empty)
            .selected(copied)
            .on_click(cx.listener(move |this, _, _, cx| this.copy(index, &source, cx)));
        let footer = row()
            .gap(px(4.))
            .text_size(px(11.))
            .line_height(px(16.))
            .text_color(theme.muted);
        let footer = match author {
            Author::User => footer
                .child(icon("check", 12., theme.accent))
                .child(tt("You"))
                .child(copy),
            Author::Assistant => footer
                .w_full()
                .justify_between()
                .child(copy)
                .child(div().min_w_0().truncate().child(metadata)),
        };
        column()
            .w_full()
            .gap(px(4.))
            .when(author == Author::User, |view| view.items_end())
            .child(view)
            .child(footer)
    }

    pub(super) fn event(
        &self,
        index: usize,
        event: Option<&Event>,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        match event {
            Some(Event::UserMessage(user)) => {
                self.blocks(index, Author::User, &user.content, String::new(), theme, cx)
            }
            Some(Event::AssistantMessage(assistant)) => self.blocks(
                index,
                Author::Assistant,
                &assistant.content,
                metadata(assistant),
                theme,
                cx,
            ),
            Some(Event::Notice(notice)) => match notice.level() {
                notice::Level::Warning => warning(notice.text.clone(), theme),
                notice::Level::Error => notice_line("warn", theme.bad, notice.text.clone()),
                _ => notice_line("info", theme.muted, notice.text.clone()),
            },
            Some(Event::TurnFinished(turn))
                if turn.result() == turn_finished::Result::Interrupted =>
            {
                notice_line("interrupt", theme.muted, tt("Interrupted"))
            }
            Some(Event::TurnFinished(_)) => notice_line("warn", theme.bad, tt("Turn failed")),
            Some(Event::PermissionRequest(request)) => message(tt("Permission"), theme)
                .child(request.tool_name.clone())
                .child(request.reason.clone()),
            Some(Event::Question(question)) => message(tt("Question"), theme)
                .children(question.items.iter().map(|item| item.question.clone())),
            Some(Event::PlanProposed(plan)) => {
                message(tt("Plan"), theme).child(markdown(&plan.plan, theme))
            }
            Some(Event::Rewound(_)) => {
                notice_line("history", theme.muted, tt("Conversation rewound"))
            }
            _ => div(),
        }
    }
}

pub(super) fn streaming(blocks: &BTreeMap<(i32, bool), String>, theme: Theme) -> Div {
    column()
        .w_full()
        .gap(px(10.))
        .children(blocks.iter().map(|((_, thinking), text)| {
            if *thinking {
                div().text_color(theme.muted).child(text.clone())
            } else {
                markdown(text, theme)
            }
        }))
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
    fn metadata_uses_only_reported_counts_including_cached_input() {
        let mut message = AssistantMessage {
            model: "model".into(),
            ..Default::default()
        };
        assert_eq!(metadata(&message), "model");
        message.usage = Some(harness_wire::harness::llm::v1::Usage {
            input_tokens: 1200,
            cache_read_input_tokens: 6000,
            cache_creation_input_tokens: 1200,
            output_tokens: 95,
        });
        assert_eq!(metadata(&message), "model · 8.4k in · 95 out");
        assert_eq!(tokens(61_550), "62k");
        assert_eq!(tokens(1_000_000), "1M");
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
