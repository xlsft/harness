use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted, ToolTitle},
    llm::v1::{ContentBlock, TextBlock, ThinkingBlock, ToolUseBlock, content_block::Block},
};
use harness_workspace::{
    Action, Command, Context, Icon, Matcher, Registry, RegistryError, ToolCall, ToolPresentation,
    content, input_json, result_json,
};

const FAMILY: ToolPresentation = ToolPresentation {
    id: "test.family",
    matches: Matcher::Prefix("mcp__"),
    icon: Icon::Tool,
    title: |_| Some("Family".into()),
    warning: None,
    patch: None,
    net_patch: None,
    body: |_| None,
    group: |_| Some("mcp".into()),
    actions: &[],
};

const SERVER: ToolPresentation = ToolPresentation {
    id: "test.server",
    matches: Matcher::Prefix("mcp__files__"),
    ..FAMILY
};

const EXACT: ToolPresentation = ToolPresentation {
    id: "test.read",
    matches: Matcher::Exact("mcp__files__read"),
    warning: Some(|_| Some("Notice".into())),
    actions: &[Action::new(Command::InterruptTurn, |call, context| {
        call.finished.is_none() && context.interruptible
    })],
    ..FAMILY
};

#[test]
fn exact_then_longest_prefix_then_generic_in_any_order() {
    for modules in [[FAMILY, SERVER, EXACT], [EXACT, SERVER, FAMILY]] {
        let registry = Registry::new(&[&modules[..1], &modules[1..]]).unwrap();
        for (name, id) in [
            ("mcp__files__read", EXACT.id),
            ("mcp__files__list", SERVER.id),
            ("mcp__other__read", FAMILY.id),
            ("MCP__files__read", "workspace.generic"),
        ] {
            let reference = ToolUseBlock {
                name: name.into(),
                ..Default::default()
            };
            let call = ToolCall {
                reference: Some(&reference),
                ..Default::default()
            };
            let card = registry.present(call, Context::default());
            assert_eq!(card.id, id);
            assert_eq!(registry.group(call), card.group);
            assert_eq!(registry.warning(call), card.warning);
            assert_eq!(
                card.warning.as_deref(),
                (id == EXACT.id).then_some("Notice")
            );
            assert_eq!(
                Registry::default().present(call, Context::default()).title,
                name
            );
        }
    }
}

#[test]
fn conflicts_are_rejected_in_either_order() {
    for (base, other, expected) in [
        (
            FAMILY,
            ToolPresentation {
                matches: EXACT.matches,
                ..FAMILY
            },
            RegistryError::DuplicateId(FAMILY.id),
        ),
        (
            FAMILY,
            ToolPresentation {
                id: SERVER.id,
                ..FAMILY
            },
            RegistryError::DuplicateMatcher(FAMILY.matches),
        ),
        (
            EXACT,
            ToolPresentation {
                id: SERVER.id,
                ..EXACT
            },
            RegistryError::DuplicateMatcher(EXACT.matches),
        ),
    ] {
        for modules in [[base, other], [other, base]] {
            assert_eq!(
                Registry::new(&[&modules[..1], &modules[1..]]).unwrap_err(),
                expected
            );
        }
    }
}

#[test]
fn empty_matchers_reserved_ids_and_ambiguous_commands_are_rejected() {
    const DUPLICATES: &[Action] = &[EXACT.actions[0]; 2];
    for invalid in [
        ToolPresentation {
            matches: Matcher::Prefix(""),
            ..FAMILY
        },
        ToolPresentation {
            matches: Matcher::Exact(""),
            ..FAMILY
        },
        ToolPresentation {
            id: "workspace.generic",
            ..FAMILY
        },
        ToolPresentation {
            id: "no_namespace",
            ..FAMILY
        },
        ToolPresentation {
            actions: DUPLICATES,
            ..EXACT
        },
    ] {
        assert!(Registry::new(&[&[invalid]]).is_err());
    }
}

#[test]
fn action_is_checked_again_after_the_tool_finishes() {
    let registry = Registry::new(&[&[EXACT]]).unwrap();
    let started = ToolCallStarted {
        name: "mcp__files__read".into(),
        ..Default::default()
    };
    let mut call = ToolCall {
        started: Some(&started),
        ..Default::default()
    };
    let context = Context {
        interruptible: true,
        ..Default::default()
    };
    assert_eq!(
        registry.present(call, context).actions,
        [Command::InterruptTurn]
    );
    assert!(!registry.allows(call, Context::default(), Command::InterruptTurn));
    let finished = ToolCallFinished::default();
    call.finished = Some(&finished);
    assert!(!registry.allows(call, context, Command::InterruptTurn));
    assert!(registry.present(call, context).actions.is_empty());
}

fn text(value: &str) -> ContentBlock {
    ContentBlock {
        block: Some(Block::Text(TextBlock {
            text: value.into(),
            ..Default::default()
        })),
    }
}

#[test]
fn disabled_feature_falls_back_to_visible_text_and_agent_summary() {
    let finished = ToolCallFinished {
        summary: "Result".into(),
        content: vec![
            text("First"),
            ContentBlock {
                block: Some(Block::Thinking(ThinkingBlock {
                    thinking: "hidden".into(),
                    ..Default::default()
                })),
            },
            text("Second"),
        ],
        ..Default::default()
    };
    let title = ToolTitle {
        title: "Renamed".into(),
        ..Default::default()
    };
    let mut call = ToolCall {
        finished: Some(&finished),
        ..Default::default()
    };
    let generic = Registry::default();
    let card = generic.present(call, Context::default());
    assert_eq!(card.title, "Result");
    assert_eq!(card.body.as_deref(), Some("First\nSecond"));
    assert!(card.actions.is_empty());
    call.title = Some(&title);
    assert_eq!(generic.present(call, Context::default()).title, "Renamed");
}

#[test]
fn unicode_text_is_bounded_and_oversized_json_is_skipped() {
    let payload = "字".repeat(400_000);
    let reference = ToolUseBlock {
        input_json: payload.clone(),
        ..Default::default()
    };
    let finished = ToolCallFinished {
        content: vec![text(&payload)],
        summary: payload.clone(),
        structured_result_json: payload,
        ..Default::default()
    };
    let call = ToolCall {
        reference: Some(&reference),
        finished: Some(&finished),
        ..Default::default()
    };
    assert!(input_json(call).is_none());
    assert!(result_json(call).is_none());
    let body = content(call).unwrap();
    assert!(body.ends_with('…'));
    assert_eq!(body.chars().count(), 16_384);
    assert_eq!(
        Registry::default()
            .present(call, Context::default())
            .title
            .chars()
            .count(),
        256
    );
}

#[test]
fn dedicated_event_visibility_is_optional_and_conflicts_with_exact_cards() {
    let hidden = ToolPresentation::hidden("tasks.todos", "TodoWrite");
    let card = ToolPresentation::exact("task.card", "TodoWrite");
    assert!(!Registry::default().hidden("TodoWrite"));
    assert!(Registry::new(&[&[hidden]]).unwrap().hidden("TodoWrite"));
    for order in [[hidden, card], [card, hidden]] {
        assert!(Registry::new(&[&order]).is_err());
    }
}

#[test]
fn row_declarations_retain_errors_and_resolve_targets_before_summaries() {
    use harness_workspace::{row_only, tool_label};
    let registry = Registry::new(&[&[ToolPresentation {
        title: |call| tool_label(call, &["path"]),
        icon: Icon::Dynamic(|_| Icon::Named("folder")),
        body: row_only,
        ..ToolPresentation::prefix("test.list", "List")
    }]])
    .unwrap();
    let start = ToolCallStarted {
        name: "ListFiles".into(),
        input_json: r#"{"path":"data","description":"  find records  "}"#.into(),
        summary: "fallback".into(),
        ..Default::default()
    };
    for is_error in [true, false] {
        let end = ToolCallFinished {
            is_error,
            content: vec![text("result")],
            ..Default::default()
        };
        let card = registry.present(
            ToolCall {
                started: Some(&start),
                finished: Some(&end),
                ..Default::default()
            },
            Context::default(),
        );
        assert_eq!(card.title, "ListFiles find records");
        assert_eq!(card.body.as_deref(), is_error.then_some("result"));
        assert_eq!(card.icon.name(), "folder");
    }
}

#[test]
fn summary_labels_do_not_leak_descriptions_or_repeat_tool_names() {
    use harness_workspace::{named_target, tool_summary};
    let start = ToolCallStarted {
        name: "Issues".into(),
        input_json: r#"{"description":"private issue body","id":"ABC-1"}"#.into(),
        summary: "Issues ABC-1".into(),
        ..Default::default()
    };
    let result = ToolCallFinished {
        summary: "Updated".into(),
        ..Default::default()
    };
    let call = ToolCall {
        started: Some(&start),
        finished: Some(&result),
        ..Default::default()
    };
    assert_eq!(named_target(call, None).as_deref(), Some("Issues ABC-1"));
    assert_eq!(
        named_target(call, Some("create".into())).as_deref(),
        Some("Issues create")
    );
    let public = ToolCallStarted {
        name: "List".into(),
        input_json: r#"{"path":" docs "}"#.into(),
        ..Default::default()
    };
    let list = ToolCall {
        started: Some(&public),
        ..call
    };
    assert_eq!(
        tool_summary(list, &["folder", "path"]).as_deref(),
        Some("List docs · Updated")
    );
}

#[test]
fn only_registered_successes_contribute_to_file_history() {
    let tool = ToolPresentation {
        patch: Some(|_| Some(Default::default())),
        net_patch: Some(|_| Some(Vec::new())),
        ..EXACT
    };
    let registry = Registry::new(&[&[tool]]).unwrap();
    let started = ToolCallStarted {
        name: "mcp__files__read".into(),
        ..Default::default()
    };
    let mut finish = ToolCallFinished::default();
    let call = ToolCall {
        started: Some(&started),
        ..Default::default()
    };
    assert!(registry.file_diff(call).is_none());
    assert!(registry.net_patch(&[]).is_none());
    assert_eq!(registry.net_patch(&[call]), Some(Vec::new()));
    for (is_error, interrupted) in [(false, false), (true, false), (false, true)] {
        finish.is_error = is_error;
        finish.interrupted = interrupted;
        let complete = ToolCall {
            finished: Some(&finish),
            ..call
        };
        assert_eq!(
            registry.file_diff(complete).is_some(),
            !is_error && !interrupted
        );
        assert!(Registry::default().file_diff(complete).is_none());
    }
}
