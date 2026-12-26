//! Session-local conversations with independent drafts and answer streams.
mod chat;
mod view;

use gpui::{
    AnyView, App, Context, Entity, Render, ScrollHandle, Subscription, Window, div, prelude::*,
};
use harness_input::Confirmation;
use harness_locales::tt;
use harness_ui::{Theme, button, icon_button, pane, row};
use harness_wire::harness::agent::v1::{
    DeleteSideChatRequest, DeleteSideChatResponse, ListSideChatsRequest, ListSideChatsResponse,
    SideChatInfo,
};

use super::{PaneContext, resource::Resource};
use chat::Chat;

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| SideChats::new(ctx, cx)).into()
}

/// Attach a new quoted question without dropping streams or drafts in other tabs.
pub(crate) fn append_quote(view: &AnyView, text: &str, _: &mut Window, cx: &mut App) {
    let Ok(chats) = view.clone().downcast::<SideChats>() else {
        return;
    };
    chats.update(cx, |this, cx| {
        if this.remote {
            return;
        }
        this.ctx.section = Some(text.to_owned());
        if !this.listing.loading() && this.listing.error().is_none() && !this.deleting.loading() {
            this.consume_quote(cx);
        }
    });
}

struct SideChats {
    ctx: PaneContext,
    remote: bool,
    listing: Resource<ListSideChatsResponse>,
    deleting: Resource<DeleteSideChatResponse>,
    tabs: Vec<(Entity<Chat>, Subscription)>,
    selected: usize,
    confirmation: Option<Confirmation>,
    scroll: ScrollHandle,
}

const QUOTE_LIMIT: usize = 600;

fn quote_line(text: &str) -> String {
    let mut line = text.split_whitespace().collect::<Vec<_>>().join(" ");
    // Tauri measures JavaScript string lengths in UTF-16 code units.
    if line.encode_utf16().count() > QUOTE_LIMIT {
        let mut units = 0;
        for (index, ch) in line.char_indices() {
            units += ch.len_utf16();
            if units >= QUOTE_LIMIT {
                line.truncate(index);
                break;
            }
        }
        line.push('…');
    }
    line
}

impl SideChats {
    fn new(ctx: PaneContext, cx: &mut Context<Self>) -> Self {
        let remote = ctx
            .session
            .as_ref()
            .and_then(|session| session.read().ok())
            .is_some_and(|session| session.info().is_some_and(|info| info.remote));
        let mut pane = SideChats {
            ctx,
            remote,
            listing: Resource::default(),
            deleting: Resource::default(),
            tabs: Vec::new(),
            selected: 0,
            confirmation: None,
            scroll: ScrollHandle::new(),
        };
        if !remote {
            pane.load(cx);
        }
        pane
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        let ctx = self.ctx.clone();
        self.listing.load_then(
            cx,
            |this| &mut this.listing,
            async move {
                ctx.service
                    .list_side_chats(ListSideChatsRequest {
                        session_id: ctx.session_id,
                    })
                    .await
            },
            |this, cx| {
                let Some(list) = this.listing.take() else {
                    return;
                };
                for info in list.side_chats {
                    this.add(Some(info), String::new(), cx);
                }
                if this.consume_quote(cx) {
                    return;
                }
                if this.tabs.is_empty() {
                    this.add(None, String::new(), cx);
                } else {
                    this.select(this.tabs.len() - 1, cx);
                }
            },
        );
    }

    fn consume_quote(&mut self, cx: &mut Context<Self>) -> bool {
        let Some(text) = self.ctx.section.take() else {
            return false;
        };
        let quote = quote_line(&text);
        if quote.is_empty() {
            return false;
        }
        self.new_chat(quote, cx);
        true
    }

    fn add(&mut self, info: Option<SideChatInfo>, quote: String, cx: &mut Context<Self>) {
        let mut context = self.ctx.clone();
        context.section = None;
        let tab = cx.new(|_| Chat::new(context, info, quote));
        let observer = cx.observe(&tab, |_, _, cx| cx.notify());
        self.selected = self.tabs.len();
        self.tabs.push((tab, observer));
        self.scroll.scroll_to_item(self.selected);
    }

    fn select(&mut self, index: usize, cx: &mut Context<Self>) {
        if self.deleting.loading() || index >= self.tabs.len() {
            return;
        }
        self.confirmation = None;
        self.deleting.clear();
        self.selected = index;
        self.tabs[index].0.update(cx, |tab, cx| tab.load(cx));
        cx.notify();
    }

    fn new_chat(&mut self, quote: String, cx: &mut Context<Self>) {
        if self.deleting.loading() {
            return;
        }
        self.confirmation = None;
        if let Some(index) = self.tabs.iter().position(|(tab, _)| {
            let chat = tab.read(cx);
            chat.info.is_none() && !chat.saving() && (quote.is_empty() || chat.quote.is_empty())
        }) {
            self.select(index, cx);
            if !quote.is_empty() {
                self.tabs[index].0.update(cx, |chat, _| {
                    chat.quote = quote;
                    chat.focus_input = true;
                });
            }
        } else {
            self.add(None, quote, cx);
        }
        self.tabs[self.selected]
            .0
            .update(cx, |chat, cx| chat.create(false, cx));
        cx.notify();
    }

    fn delete(&mut self, cx: &mut Context<Self>) {
        let Some((chat, _)) = self.tabs.get(self.selected) else {
            return;
        };
        let Some(info) = &chat.read(cx).info else {
            return;
        };
        if self.deleting.loading()
            || !self
                .confirmation
                .as_ref()
                .is_some_and(|field| field.target() == info.title && field.valid(cx))
        {
            return;
        }
        let service = self.ctx.service.clone();
        let request = DeleteSideChatRequest {
            session_id: self.ctx.session_id.clone(),
            side_chat_id: info.side_chat_id.clone(),
        };
        self.deleting.load_then(
            cx,
            |this| &mut this.deleting,
            async move { service.delete_side_chat(request).await },
            |this, cx| {
                drop(this.tabs.remove(this.selected));
                if this.consume_quote(cx) {
                    return;
                }
                this.confirmation = None;
                if this.tabs.is_empty() {
                    this.add(None, String::new(), cx);
                } else {
                    this.select(this.selected.saturating_sub(1), cx);
                }
            },
        );
    }
}

impl Render for SideChats {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let frame = pane::frame(theme);
        if self.remote {
            return frame.child(pane::empty(
                "chat",
                tt("session.sideChat.remoteTitle"),
                tt("session.sideChat.remoteHint"),
                theme,
            ));
        }
        if let Some(error) = self.listing.error() {
            return frame.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        let Some((active, _)) = self.tabs.get(self.selected) else {
            return frame.child(pane::loading(theme));
        };
        let tab = active.read(cx);
        let locked = self.deleting.loading();
        let mut view = frame.child(
            pane::toolbar(theme)
                .child(
                    row()
                        .id("side-tabs")
                        .h_full()
                        .min_w_0()
                        .flex_1()
                        .overflow_x_scroll()
                        .track_scroll(&self.scroll)
                        .children(
                            self.tabs
                                .iter()
                                .enumerate()
                                .filter_map(|(index, (tab, _))| {
                                    let title = match &tab.read(cx).info {
                                        Some(info) => info.title.clone(),
                                        None if self.tabs.len() > 1 => {
                                            tt("sideChat.title").to_owned()
                                        }
                                        None => return None,
                                    };
                                    Some(
                                        pane::tab(
                                            ("side-tab", index),
                                            title,
                                            self.selected == index,
                                            theme,
                                        )
                                        .on_click(
                                            cx.listener(move |this, _, _, cx| {
                                                this.select(index, cx)
                                            }),
                                        ),
                                    )
                                }),
                        ),
                )
                .when(tab.info.is_some(), |bar| {
                    bar.child(
                        icon_button("close-chat", "close", tt("session.sideChat.close"), theme)
                            .disabled(locked || tab.saving())
                            .on_click(cx.listener(|this, _, window, cx| {
                                let Some(info) = &this.tabs[this.selected].0.read(cx).info else {
                                    return;
                                };
                                this.confirmation =
                                    Some(Confirmation::new(info.title.clone(), window, cx));
                                cx.notify();
                            })),
                    )
                })
                .child(
                    icon_button("new-chat", "plus", tt("session.sideChat.create"), theme)
                        .disabled(locked || tab.saving())
                        .on_click(cx.listener(|this, _, _, cx| this.new_chat(String::new(), cx))),
                ),
        );
        if let Some(error) = self.deleting.error() {
            view = view.child(pane::error(error.to_owned(), theme));
        }
        if let (Some(field), Some(info)) = (&self.confirmation, &tab.info) {
            return view
                .child(
                    pane::body("delete-chat", theme)
                        .child(pane::section(tt("session.sideChat.deleteTitle"), theme))
                        .child(
                            div()
                                .text_color(theme.bad)
                                .child(tt("session.sideChat.deleteWarning")),
                        )
                        .child(field.field(theme))
                        .child(
                            row()
                                .child(
                                    button("cancel-delete", tt("common.action.cancel"), theme)
                                        .disabled(locked)
                                        .on_click(cx.listener(|this, _, _, cx| {
                                            this.confirmation = None;
                                            this.deleting.clear();
                                            cx.notify();
                                        })),
                                )
                                .child(
                                    button(
                                        "delete-chat-confirm",
                                        tt("common.action.delete"),
                                        theme,
                                    )
                                    .color(theme.bad)
                                    .disabled(
                                        locked || field.target() != info.title || !field.valid(cx),
                                    )
                                    .on_click(cx.listener(|this, _, _, cx| this.delete(cx))),
                                ),
                        ),
                )
                .when(locked, |view| view.child(pane::loading(theme)));
        }
        view.child(active.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_are_single_line_and_never_cut_a_character() {
        assert_eq!(quote_line(" alpha\n\t  beta "), "alpha beta");
        let emoji = "😃".repeat(QUOTE_LIMIT / 2);
        assert_eq!(quote_line(&emoji), emoji);
        assert_eq!(
            quote_line(&format!("{emoji}a")),
            format!("{}…", "😃".repeat(QUOTE_LIMIT / 2 - 1))
        );
        let exact = "指".repeat(QUOTE_LIMIT);
        assert_eq!(quote_line(&exact), exact);
        assert_eq!(
            quote_line(&format!("{exact}a")),
            format!("{}…", "指".repeat(QUOTE_LIMIT - 1))
        );
    }
}

#[cfg(test)]
#[path = "side_chats/test/fixtures/pane.rs"]
mod lifecycle;
