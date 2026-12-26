use super::timeline::{Row, Timeline};
use harness_wire::harness::{
    agent::v1::{
        AssistantDelta, AssistantMessage, PermissionRequest, Rewound, SessionEvent,
        ToolCallFinished, ToolCallStarted, ToolTitle, UserMessage, assistant_delta::Delta,
        rewind_request::Mode, session_event::Event,
    },
    llm::v1::{ContentBlock, TextBlock, ToolUseBlock, content_block::Block},
};

fn frame(event: Event) -> SessionEvent {
    SessionEvent {
        event: Some(event),
        ..Default::default()
    }
}

fn fragment(text: &str) -> SessionEvent {
    frame(Event::AssistantDelta(AssistantDelta {
        message_id: "message".into(),
        delta: Some(Delta::Text(text.into())),
        ..Default::default()
    }))
}

fn finish(block: Block) -> SessionEvent {
    frame(Event::AssistantMessage(AssistantMessage {
        message_id: "message".into(),
        content: vec![ContentBlock { block: Some(block) }],
        ..Default::default()
    }))
}

#[test]
fn streaming_fragments_are_replaced_in_place_by_the_authoritative_message() {
    let mut timeline = Timeline::default();
    let mut events = vec![fragment("Hel"), fragment("lo")];
    timeline.append(&events);
    let [Row::Streaming(blocks)] = &timeline.rows[..] else {
        panic!("expected one assistant row")
    };
    assert_eq!(blocks[&(0, false)], "Hello");
    events.push(finish(Block::Text(TextBlock {
        text: "Final".into(),
        ..Default::default()
    })));
    assert!(timeline.append(&events).contains(&0));
    assert!(matches!(timeline.rows[..], [Row::Event(2)]));
    assert!(timeline.append(&events).is_empty());
}

#[test]
fn tool_reference_start_title_and_result_share_a_row_without_hiding_permission() {
    let events = [
        fragment("temporary"),
        frame(Event::ToolTitle(ToolTitle {
            tool_use_id: "call".into(),
            title: "Future tool".into(),
        })),
        finish(Block::ToolUse(ToolUseBlock {
            id: "call".into(),
            name: "Unknown".into(),
            ..Default::default()
        })),
        frame(Event::ToolCallStarted(ToolCallStarted {
            tool_use_id: "call".into(),
            ..Default::default()
        })),
        frame(Event::PermissionRequest(PermissionRequest::default())),
        frame(Event::ToolCallFinished(ToolCallFinished {
            tool_use_id: "call".into(),
            ..Default::default()
        })),
    ];
    for split in 0..=events.len() {
        let mut timeline = Timeline::default();
        timeline.append(&events[..split]);
        timeline.append(&events);
        assert!(matches!(&timeline.rows[..], [Row::Tool(id), Row::Event(4)] if id == "call"));
    }
}

#[test]
fn conversation_rewind_discards_the_old_checkpoint_and_streaming_indexes() {
    let mut timeline = Timeline::default();
    let events = [
        frame(Event::UserMessage(UserMessage {
            uuid: "checkpoint".into(),
            ..Default::default()
        })),
        fragment("discarded"),
        frame(Event::Rewound(Rewound {
            checkpoint_id: "checkpoint".into(),
            mode: Mode::Conversation.into(),
            ..Default::default()
        })),
        fragment("new"),
    ];
    timeline.append(&events[..2]);
    timeline.append(&events);
    let [Row::Event(2), Row::Streaming(blocks)] = &timeline.rows[..] else {
        panic!("expected rewind then new answer")
    };
    assert_eq!(blocks[&(0, false)], "new");
}

#[test]
fn variable_height_updates_keep_the_visible_offset_and_follow_the_tail() {
    use super::Transcript;
    use gpui::{ListOffset, px};
    use harness_workspace::Registry;
    use std::sync::Arc;

    let mut view = Transcript::new(Arc::new(Registry::default()));
    view.timeline.rows.extend((0..10_000).map(Row::Event));
    view.resize(Default::default());
    assert_eq!(view.list.logical_scroll_top().item_ix, 10_000);
    view.list.scroll_to(ListOffset {
        item_ix: 20,
        offset_in_item: px(12.),
    });
    view.timeline.rows.push(Row::Event(10_000));
    view.resize([20, 10_000].into());
    let after = view.list.logical_scroll_top();
    assert_eq!(after.item_ix, 20);
    assert_eq!(after.offset_in_item, px(12.));
    assert_eq!(view.list.item_count(), 10_001);
}
