use super::{AskSideChatResponse, Chat, Event, PaneContext, SideChatInfo, SideChatMessage};
use gpui::WeakEntity;
use harness_actions::Service;

pub(super) fn chat() -> Chat {
    let ctx = PaneContext {
        shell: WeakEntity::new_invalid(),
        service: Service::new(async_channel::bounded(1).0),
        session_id: "session".into(),
        session: None,
        section: None,
    };
    Chat::new(
        ctx,
        Some(SideChatInfo {
            session_id: "session".into(),
            side_chat_id: "thread".into(),
            title: "Side chat".into(),
            ..Default::default()
        }),
        "the original quotation".into(),
    )
}

pub(super) fn question() -> AskSideChatResponse {
    AskSideChatResponse {
        event: Some(Event::Question(SideChatMessage {
            message_id: "q".into(),
            role: "user".into(),
            text: "What changed?".into(),
            quote: "the original quotation".into(),
            ..Default::default()
        })),
        side_chat: None,
    }
}

pub(super) fn delta(text: &str) -> AskSideChatResponse {
    AskSideChatResponse {
        event: Some(Event::Delta(text.into())),
        side_chat: None,
    }
}

pub(super) fn answer() -> AskSideChatResponse {
    AskSideChatResponse {
        event: Some(Event::Answer(SideChatMessage {
            message_id: "a".into(),
            role: "assistant".into(),
            text: "The finished answer.".into(),
            ..Default::default()
        })),
        side_chat: Some(SideChatInfo {
            session_id: "session".into(),
            side_chat_id: "thread".into(),
            title: "What changed?".into(),
            message_count: 2,
            ..Default::default()
        }),
    }
}

pub(super) fn queued(
    cx: &mut gpui::TestAppContext,
) -> (
    gpui::Entity<Chat>,
    async_channel::Receiver<harness_actions::Command>,
    &mut gpui::VisualTestContext,
) {
    cx.update(harness_input::init);
    let (sender, receiver) = async_channel::bounded(8);
    let (tab, cx) = cx.add_window_view(|_, _| {
        let mut tab = chat();
        tab.loaded = true;
        tab.ctx.service = Service::new(sender);
        tab
    });
    cx.run_until_parked();
    (tab, receiver, cx)
}
