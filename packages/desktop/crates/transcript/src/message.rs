use std::sync::Arc;

use gpui::{Context, Div, SharedString, div, prelude::*, px};
use harness_locales::tt;
use harness_session::Session;
use harness_ui::{Theme, column, copy_button, icon, icon_button, row, tooltip};
use harness_wire::harness::{
    agent::v1::{SessionEvent, session_event::Event},
    llm::v1::{ContentBlock, content_block::Block},
};

use crate::{
    AppendDraft, AskSideChat, Transcript, content::metadata, time::timestamp, user, user_bubble,
};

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

#[derive(Clone, Copy)]
enum Action {
    Edit,
    Reply,
    SideChat,
}

impl Action {
    fn available(self, session: &Session, view: &Transcript) -> bool {
        session.writable()
            && (!matches!(self, Self::SideChat) || session.info().is_some_and(view.side_chat))
    }

    fn label(self) -> (&'static str, &'static str) {
        match self {
            Self::Edit => ("edit", tt("transcript.message.editDraft")),
            Self::Reply => ("quote", tt("transcript.message.reply")),
            Self::SideChat => ("chat", tt("transcript.message.startSideChat")),
        }
    }

    fn dispatch(self, source: &str, cx: &mut Context<Transcript>) {
        match self {
            Self::Edit => cx.emit(AppendDraft {
                text: source.to_owned(),
            }),
            Self::Reply => cx.emit(AppendDraft {
                text: quote(source),
            }),
            Self::SideChat => cx.emit(AskSideChat {
                text: source.to_owned(),
            }),
        }
    }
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

impl Transcript {
    pub(super) fn message(
        &self,
        index: usize,
        frame: &SessionEvent,
        current: &Session,
        theme: Theme,
        window: &mut gpui::Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let (author, parts) = match frame.event.as_ref() {
            Some(Event::UserMessage(user)) => (Author::User, &user.content),
            Some(Event::AssistantMessage(assistant)) => (Author::Assistant, &assistant.content),
            _ => return div(),
        };
        let layer = crate::selection::Layer::new(index, &self.selection, theme, cx);
        let mut body = match author {
            Author::User => user_bubble(theme),
            Author::Assistant => column().w_full().gap(px(10.)),
        };
        let mut previews = harness_ui::Previews::default();
        for (part_index, part) in parts.iter().enumerate() {
            body = match part.block.as_ref() {
                Some(Block::Text(text)) if text.object.is_some() => {
                    body.child(tt("common.label.attachment"))
                }
                Some(Block::Text(text)) if author == Author::Assistant => {
                    body.child(harness_markdown::decorated_blocks(
                        ("markdown", part_index),
                        &text.text,
                        &theme,
                        Some(layer.markdown(part_index)),
                    ))
                }
                Some(Block::Text(text))
                    if parts.len() == 1
                        && let Some((id, output)) = harness_workspace::task::parse(&text.text) =>
                {
                    crate::task::output(id, output, theme, cx)
                }
                Some(Block::Text(text))
                    if parts.len() == 1
                        && let Some(card) =
                            crate::review::render(&text.text, &layer, theme, cx) =>
                {
                    card
                }
                Some(Block::Text(text)) => match attachment(&text.text) {
                    Some(name) => body.child(name.to_owned()),
                    None => {
                        body.children(user::sections(&text.text, theme, part_index, layer.clone()))
                    }
                },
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
                Some(Block::Document(_)) => body.child(tt("common.label.document")),
                _ => body,
            };
        }
        let source: Arc<str> = copy_source(parts, author).into();
        let selected = self.selection.text(index).map(Arc::<str>::from);
        let empty = source.trim().is_empty();
        let passage = selected.as_ref().unwrap_or(&source);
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
                        .tooltip(tooltip(tt("transcript.message.readReceipt")))
                        .child(icon("check", 12., theme.accent))
                        .child(div().ml(px(-7.)).child(icon("check", 12., theme.accent))),
                )
                .child(timestamp(index, &frame.timestamp));
        } else {
            let plain = source.clone();
            let selection = selected.clone();
            footer = footer.child(
                copy_button(
                    "plain",
                    "clipboard",
                    if selection.is_some() {
                        tt("common.action.copySelection")
                    } else if empty {
                        tt("transcript.message.copyUnavailable")
                    } else {
                        tt("common.action.copyText")
                    },
                    theme,
                    move || {
                        selection.as_ref().map_or_else(
                            || harness_markdown::plain_text(&plain, &theme),
                            |value| value.to_string(),
                        )
                    },
                )
                .disabled(empty),
            );
        }
        let (glyph, label) = match author {
            Author::User if selected.is_some() => ("copy", tt("common.action.copySelection")),
            Author::User => ("copy", tt("transcript.message.copy")),
            Author::Assistant => ("md", tt("transcript.message.copyMarkdown")),
        };
        let raw = if author == Author::User {
            passage.clone()
        } else {
            source.clone()
        };
        footer = footer.child(
            copy_button(
                "source",
                glyph,
                if empty {
                    tt("transcript.message.copyUnavailable")
                } else {
                    label
                },
                theme,
                move || raw.to_string(),
            )
            .disabled(empty),
        );
        let primary = match author {
            Author::User if selected.is_some() => Action::Reply,
            Author::User => Action::Edit,
            Author::Assistant => Action::Reply,
        };
        for action in [primary, Action::SideChat] {
            if empty || !action.available(current, self) {
                continue;
            }
            let (glyph, label) = if selected.is_some() && matches!(action, Action::SideChat) {
                ("chat", tt("session.sideChat.create"))
            } else {
                action.label()
            };
            let source = passage.clone();
            let log = self.log_id.clone();
            let session = self.session.as_ref().map(Arc::downgrade);
            footer = footer.child(
                icon_button(glyph, glyph, label, theme)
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
                        if !active.read().is_ok_and(|current| {
                            current.log_id() == log && action.available(&current, this)
                        }) {
                            return;
                        }
                        this.selection.clear();
                        cx.notify();
                        action.dispatch(&source, cx);
                    })),
            );
        }
        if let Some(Event::AssistantMessage(assistant)) = frame.event.as_ref() {
            footer = self
                .speech_button(footer, index, current, theme, cx)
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
                .when(selected.is_some(), |view| {
                    view.on_mouse_down_out(cx.listener(|this, _, _, cx| {
                        this.selection.clear();
                        cx.notify();
                    }))
                })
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
    fn side_chats_require_both_a_registered_pane_and_a_writable_session() {
        use harness_wire::harness::agent::v1::{SessionInfo, SubscribeResponse};
        let mut session = Session::new("chat");
        session.apply(SubscribeResponse {
            session: Some(SessionInfo {
                id: "chat".into(),
                ..Default::default()
            }),
            ..Default::default()
        });
        let view = Transcript::new(Arc::default());
        assert!(Action::Reply.available(&session, &view));
        assert!(!Action::SideChat.available(&session, &view));
        let view = view.with_side_chat(|info| info.id == "chat");
        assert!(Action::SideChat.available(&session, &view));
        session.subscribe();
        assert!(!Action::SideChat.available(&session, &view));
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
