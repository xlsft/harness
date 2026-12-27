use harness_git::TOOLS;
use harness_wire::harness::{
    agent::v1::{ToolCallFinished, ToolCallStarted},
    llm::v1::{ContentBlock, TextBlock, ToolUseBlock, content_block::Block},
};
use harness_workspace::{Card, Context, Icon, Registry, ToolCall};

fn present(name: &str, input: &str) -> Card {
    let start = ToolCallStarted {
        tool_use_id: "git-1".into(),
        name: name.into(),
        input_json: input.into(),
        summary: "Agent summary".into(),
    };
    Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            started: Some(&start),
            ..Default::default()
        },
        Context::default(),
    )
}

#[test]
fn worktrees_preserve_optional_branch_and_base() {
    for (input, expected) in [
        ("{}", "Enter worktree"),
        (r#"{"name":"demo"}"#, "Enter worktree demo"),
        (r#"{"base_ref":"main"}"#, "Enter worktree from main"),
        (
            r#"{"name":"demo","base_ref":"main"}"#,
            "Enter worktree demo from main",
        ),
    ] {
        let card = present("EnterWorktree", input);
        assert_eq!(card.icon, Icon::Named("branch"));
        assert_eq!(card.title, format!("EnterWorktree {expected}"));
    }
    assert_eq!(
        present("ProposeBranch", r#"{"name":"feat/ui"}"#).title,
        "ProposeBranch Suggest branch feat/ui"
    );
    let sync = present("SyncWithBase", r#"{"base_ref":"release"}"#);
    assert_eq!(sync.icon, Icon::Diff);
    assert_eq!(sync.title, "SyncWithBase Sync with release");
    assert_eq!(
        present("SyncWithBase", "{}").title,
        "SyncWithBase Sync with base"
    );
}

#[test]
fn removal_distinguishes_discarding_changes_from_leaving() {
    for (input, expected) in [
        (
            r#"{"action":"remove","discard_changes":true}"#,
            "Remove worktree, discarding changes",
        ),
        (
            r#"{"action":"remove","discard_changes":false}"#,
            "Remove worktree",
        ),
        (r#"{"action":"keep"}"#, "Leave worktree"),
        (r#"{"action":"unknown"}"#, "Agent summary"),
    ] {
        assert_eq!(
            present("ExitWorktree", input).title,
            format!("ExitWorktree {expected}")
        );
    }
}

#[test]
fn pull_requests_accept_numbers_and_urls_without_capturing_preview_tools() {
    assert_eq!(present("PrBind", r#"{"pr":12}"#).title, "PrBind 12");
    assert_eq!(
        present("PrStatus", r#"{"pr":"https://example.org/pull/12"}"#).title,
        "PrStatus https://example.org/pull/12"
    );
    for name in ["PrUnbind", "PrStatus"] {
        let card = present(name, "{}");
        assert_eq!(card.icon, Icon::Named("pull-request"));
        assert_eq!(card.title, format!("{name} Agent summary"));
    }
    assert_eq!(present("PreviewStart", "{}").id, "workspace.generic");
}

#[test]
fn missing_switches_never_report_a_change() {
    for (name, input, expected) in [
        ("PrMonitor", r#"{"enabled":true}"#, "Watch the pull request"),
        (
            "PrMonitor",
            r#"{"enabled":false}"#,
            "Stop watching the pull request",
        ),
        (
            "PrAutoMerge",
            r#"{"enabled":true,"method":"squash"}"#,
            "Turn on auto-merge (squash)",
        ),
        ("PrAutoMerge", r#"{"enabled":true}"#, "Turn on auto-merge"),
        (
            "PrAutoMerge",
            r#"{"enabled":false,"method":"merge"}"#,
            "Turn off auto-merge",
        ),
        ("PrAutoMerge", "{}", "Agent summary"),
        ("PrMonitor", "{", "Agent summary"),
    ] {
        let card = present(name, input);
        assert_eq!(card.title, format!("{name} {expected}"));
        assert!(card.actions.is_empty());
    }
}

#[test]
fn replay_only_worktrees_hide_success_output_but_retain_errors() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    for (name, input, failed, expected) in [
        ("PrBind", r#"{"pr":12}"#, false, Some("Bound PR #12")),
        ("EnterWorktree", "{}", false, None),
        ("EnterWorktree", "{}", true, Some("Not a Git repository")),
    ] {
        let reference = ToolUseBlock {
            name: name.into(),
            input_json: input.into(),
            ..Default::default()
        };
        let result = ToolCallFinished {
            is_error: failed,
            content: vec![ContentBlock {
                block: Some(Block::Text(TextBlock {
                    text: expected.unwrap_or("Created new worktree").into(),
                    ..Default::default()
                })),
            }],
            ..Default::default()
        };
        let card = registry.present(
            ToolCall {
                reference: Some(&reference),
                finished: Some(&result),
                ..Default::default()
            },
            Context::default(),
        );
        assert_eq!(card.body.as_deref(), expected);
        assert!(card.actions.is_empty());
    }
}

#[test]
fn worktree_rows_keep_the_confirmed_branch_without_the_full_output() {
    let started = ToolCallStarted {
        name: "EnterWorktree".into(),
        input_json: r#"{"base_ref":"main"}"#.into(),
        ..Default::default()
    };
    let finished = ToolCallFinished {
        summary: "Entered feat/demo".into(),
        ..Default::default()
    };
    let card = Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            started: Some(&started),
            finished: Some(&finished),
            ..Default::default()
        },
        Context::default(),
    );
    assert_eq!(
        card.title,
        "EnterWorktree Enter worktree from main · Entered feat/demo"
    );
}
