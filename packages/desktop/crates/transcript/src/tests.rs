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

#[test]
fn command_notices_keep_order_and_exclude_empty_actions_and_model_invocations() {
    use harness_wire::harness::agent::v1::{SkillInvoked, SlashCommandResult};

    let mut timeline = Timeline::default();
    let events = [
        frame(Event::SlashCommandResult(Default::default())),
        frame(Event::SkillInvoked(SkillInvoked {
            name: "deploy".into(),
            ..Default::default()
        })),
        frame(Event::SkillInvoked(SkillInvoked {
            tool_use_id: "call".into(),
            ..Default::default()
        })),
        frame(Event::SlashCommandResult(SlashCommandResult {
            text: "Ready".into(),
            ..Default::default()
        })),
    ];
    timeline.append(&events, &Default::default(), &[]);
    assert!(matches!(timeline.rows[..], [Row::Event(1), Row::Event(3)]));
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
    timeline.append(&events, &Default::default(), &[]);
    let [Row::Streaming(stream)] = &timeline.rows[..] else {
        panic!("expected one assistant row")
    };
    assert_eq!(stream.blocks[&(0, false)], "Hello");
    events.push(finish(Block::Text(TextBlock {
        text: "Final".into(),
        ..Default::default()
    })));
    assert!(
        timeline
            .append(&events, &Default::default(), &[])
            .contains(&0)
    );
    assert!(matches!(timeline.rows[..], [Row::Event(2)]));
    assert!(
        timeline
            .append(&events, &Default::default(), &[])
            .is_empty()
    );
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
        timeline.append(&events[..split], &Default::default(), &[]);
        timeline.append(&events, &Default::default(), &[]);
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
    timeline.append(&events[..2], &Default::default(), &[]);
    timeline.append(&events, &Default::default(), &[]);
    let [Row::Event(2), Row::Streaming(stream)] = &timeline.rows[..] else {
        panic!("expected rewind then new answer")
    };
    assert_eq!(stream.blocks[&(0, false)], "new");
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

#[test]
fn a_contribution_moves_between_the_tail_and_the_latest_inline_position() {
    use crate::EventPresentation;
    use harness_workspace::{Placement, Registry, ToolPresentation};
    let registry = Registry::new(&[&[ToolPresentation::hidden("tasks.plan", "Update")]]).unwrap();
    let presenters = [EventPresentation {
        id: "tasks.progress",
        placement: |event| match event {
            Event::TaskStarted(_) => Some(Placement::Pinned),
            Event::TaskFinished(_) => Some(Placement::Inline),
            Event::SessionEnded(_) => Some(Placement::Remove),
            _ => None,
        },
        render: |_, _, _| gpui::div(),
    }];
    let events = [
        frame(Event::ToolCallStarted(ToolCallStarted {
            name: "Update".into(),
            tool_use_id: "call".into(),
            ..Default::default()
        })),
        frame(Event::TaskStarted(Default::default())),
        frame(Event::ToolCallFinished(ToolCallFinished {
            tool_use_id: "call".into(),
            ..Default::default()
        })),
        frame(Event::Notice(Default::default())),
        frame(Event::TaskFinished(Default::default())),
        frame(Event::Notice(Default::default())),
        frame(Event::TaskStarted(Default::default())),
        frame(Event::SessionEnded(Default::default())),
    ];
    let mut timeline = Timeline::default();
    timeline.append(&events[..2], &registry, &presenters);
    timeline.append(&events[..4], &registry, &presenters);
    assert!(matches!(
        timeline.rows[..],
        [Row::Event(3), Row::Presentation { event: 1, .. }]
    ));
    timeline.append(&events[..6], &registry, &presenters);
    assert!(matches!(
        timeline.rows[..],
        [
            Row::Event(3),
            Row::Presentation { event: 4, .. },
            Row::Event(5)
        ]
    ));
    timeline.append(&events[..7], &registry, &presenters);
    assert!(matches!(
        timeline.rows[..],
        [
            Row::Event(3),
            Row::Event(5),
            Row::Presentation { event: 6, .. }
        ]
    ));
    timeline.append(&events, &registry, &presenters);
    assert!(matches!(timeline.rows[..], [Row::Event(3), Row::Event(5)]));
    let mut minimal = Timeline::default();
    minimal.append(&events, &Default::default(), &[]);
    assert!(matches!(minimal.rows[0], Row::Tool(_)));
}

#[test]
fn pinned_updates_after_a_rewound_prompt_are_removed() {
    use crate::EventPresentation;
    use harness_workspace::Placement;
    let presenters = [EventPresentation {
        id: "progress",
        placement: |event| matches!(event, Event::TaskStarted(_)).then_some(Placement::Pinned),
        render: |_, _, _| gpui::div(),
    }];
    let events = [
        frame(Event::UserMessage(UserMessage {
            uuid: "prompt".into(),
            ..Default::default()
        })),
        frame(Event::TaskStarted(Default::default())),
        frame(Event::Rewound(Rewound {
            checkpoint_id: "prompt".into(),
            mode: Mode::Conversation.into(),
            ..Default::default()
        })),
    ];
    let mut timeline = Timeline::default();
    timeline.append(&events[..2], &Default::default(), &presenters);
    timeline.append(&events, &Default::default(), &presenters);
    assert!(matches!(timeline.rows[..], [Row::Event(2)]));
}

#[test]
fn reasoning_keeps_its_disclosure_identity_and_duration_after_finalization() {
    let mut timeline = Timeline::default();
    let mut events = vec![
        frame(Event::AssistantDelta(AssistantDelta {
            message_id: "message".into(),
            delta: Some(Delta::Thinking("Working".into())),
            ..Default::default()
        })),
        finish(Block::Thinking(
            harness_wire::harness::llm::v1::ThinkingBlock {
                thinking: "Complete".into(),
                ..Default::default()
            },
        )),
    ];
    events[0].timestamp = "2026-11-03T12:00:00Z".into();
    events[1].timestamp = "2026-11-03T12:00:02.900Z".into();
    timeline.append(&events[..1], &Default::default(), &[]);
    assert_eq!(timeline.position(0), Some(0));
    timeline.append(&events, &Default::default(), &[]);
    assert_eq!(timeline.origin(1), 0);
    assert_eq!(timeline.position(0), Some(0));
    assert_eq!(timeline.elapsed((0, 0)), Some(3));
}

#[test]
fn opaque_reasoning_does_not_leave_an_empty_row() {
    let mut timeline = Timeline::default();
    let events = [finish(Block::Thinking(Default::default()))];
    timeline.append(&events, &Default::default(), &[]);
    assert!(timeline.rows.is_empty());
}

#[test]
fn parallel_calls_group_by_assistant_event_and_leave_no_group_after_rewind() {
    let mut timeline = Timeline::default();
    let mut events = vec![frame(Event::UserMessage(UserMessage {
        uuid: "before".into(),
        ..Default::default()
    }))];
    for names in [&["read", "list"][..], &["next", "other"], &["alone"]] {
        events.push(frame(Event::AssistantMessage(AssistantMessage {
            content: names
                .iter()
                .map(|name| ContentBlock {
                    block: Some(Block::ToolUse(ToolUseBlock {
                        id: (*name).into(),
                        name: (*name).into(),
                        ..Default::default()
                    })),
                })
                .collect(),
            ..Default::default()
        })));
    }
    timeline.append(&events, &Default::default(), &[]);
    assert_eq!(timeline.parallel["read"], timeline.parallel["list"]);
    assert_ne!(timeline.parallel["list"], timeline.parallel["next"]);
    assert!(!timeline.parallel.contains_key("alone"));
    events.push(frame(Event::Rewound(Rewound {
        checkpoint_id: "before".into(),
        mode: Mode::Conversation.into(),
        ..Default::default()
    })));
    timeline.append(&events, &Default::default(), &[]);
    assert!(timeline.parallel.is_empty());
}
