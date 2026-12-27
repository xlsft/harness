use harness_media::TOOLS;
use harness_wire::harness::agent::v1::{ToolCallFinished, ToolCallStarted};
use harness_workspace::{Card, Command, Context, FileTarget, Icon, Registry, ToolCall};

const LOCAL: Context = Context {
    remote: false,
    interruptible: false,
    can_open_file: true,
};

fn present(name: &str, input: &str, result: &str) -> Card {
    Registry::new(&[TOOLS]).unwrap().present(
        ToolCall {
            started: Some(&ToolCallStarted {
                name: name.into(),
                input_json: input.into(),
                ..Default::default()
            }),
            finished: Some(&ToolCallFinished {
                structured_result_json: result.into(),
                ..Default::default()
            }),
            ..Default::default()
        },
        LOCAL,
    )
}

#[test]
fn show_labels_the_request_and_reveals_only_the_validated_local_result() {
    let registry = Registry::new(&[TOOLS]).unwrap();
    let started = ToolCallStarted {
        name: "Show".into(),
        input_json: r#"{"target":"file","path":"src/x.go","line":10,"end_line":20}"#.into(),
        ..Default::default()
    };
    let mut end = ToolCallFinished {
        structured_result_json:
            r#"{"target":"file","path":"/p/src/x.go","line":10,"end_line":15,"shown":true}"#.into(),
        ..Default::default()
    };
    for (error, interrupted) in [(false, false), (true, false), (false, true)] {
        end.is_error = error;
        end.interrupted = interrupted;
        let call = ToolCall {
            started: Some(&started),
            finished: Some(&end),
            ..Default::default()
        };
        let card = registry.present(call, LOCAL);
        assert_eq!(card.icon, Icon::File);
        if error || interrupted {
            assert_eq!(card.title, "Show src/x.go:10-20");
            assert!(card.actions.is_empty());
            continue;
        }
        assert_eq!(card.title, "Show src/x.go:10-20 · Files");
        assert_eq!(
            registry.file_target(call, LOCAL),
            Some(FileTarget {
                path: "/p/src/x.go".into(),
                line: Some(10)
            })
        );
        assert!(
            registry
                .present(
                    call,
                    Context {
                        remote: true,
                        ..LOCAL
                    }
                )
                .actions
                .is_empty()
        );
    }
}

#[test]
fn show_links_and_session_diffs_are_inert_without_a_pane() {
    for (input, result, expected, icon) in [
        (
            r#"{"target":"url","url":"https://example.org"}"#,
            r#"{"target":"url","path":"/p/a"}"#,
            "Show https://example.org · Browser",
            Icon::Named("globe"),
        ),
        (
            r#"{"target":"diff"}"#,
            r#"{"target":"diff"}"#,
            "Show Diff · Changes",
            Icon::Diff,
        ),
        (
            r#"{"target":"diff","path":"a.rs"}"#,
            r#"{"target":"diff","shown":false}"#,
            "Show Diff a.rs · not shown",
            Icon::Diff,
        ),
        (
            r#"{"target":"url","url":"file:///tmp/x"}"#,
            "{}",
            "Show",
            Icon::Named("globe"),
        ),
    ] {
        let card = present("Show", input, result);
        assert_eq!(card.title, expected);
        assert_eq!(card.icon, icon);
        assert!(card.actions.is_empty());
    }
}

#[test]
fn image_aliases_share_one_group_and_count_actual_files() {
    for name in ["ImageGeneration", "ImageGenerate"] {
        let input = r#"{"file_path":"/p/fox.png","prompt":"a fox","count":3}"#;
        let card = present(
            name,
            input,
            r#"{"files":[{"filePath":"/p/fox-1.png"},{"filePath":"/p/fox-2.png"}]}"#,
        );
        assert_eq!(card.icon, Icon::Named("image"));
        assert_eq!(card.title, format!("{name} /p/fox.png · 2 images"));
        assert_eq!(card.group.as_deref(), Some("media.images"));
        assert!(card.actions.is_empty());
        let one = present(name, input, r#"{"files":[{"filePath":"/p/fox.jpg"}]}"#);
        assert_eq!(one.title, format!("{name} /p/fox.png · 1 image"));
        assert_eq!(one.actions, [Command::OpenFile]);
    }
}

#[test]
fn sent_file_rows_preserve_order_and_exclude_binary_payloads() {
    let card = present(
        "SendUserFile",
        r#"{"files":["a","b","c"]}"#,
        r#"{"status":"proactive","caption":"Reports","files":[{"name":"a","size":1,"data":"YQ=="},{"name":"b","size":1536},{"name":"c","size":1572864}]}"#,
    );
    assert_eq!(card.title, "SendUserFile a, b, c");
    assert_eq!(card.warning.as_deref(), Some("sent without asking"));
    assert_eq!(
        card.body.as_deref(),
        Some("Reports\na · 1 B\nb · 2 KB\nc · 1.5 MB")
    );
    assert!(card.actions.is_empty());
    let card = present(
        "SendUserFile",
        r#"{"files":["x"]}"#,
        r#"{"files":[{"name":"x","size":0,"path":"/p/x"}]}"#,
    );
    assert_eq!(card.actions, [Command::OpenFile]);
    assert_eq!(card.warning, None);
}

#[test]
fn publishing_prefers_title_then_file_path_then_name_and_never_embeds_content() {
    for (input, expected) in [
        (r#"{"title":"Report","file_path":"file"}"#, "Report"),
        (r#"{"file_path":"file","name":"name"}"#, "file"),
        (r#"{"name":"name","content":"<html>"}"#, "name"),
    ] {
        let card = present("ArtifactPublish", input, "{}");
        assert_eq!(card.title, format!("ArtifactPublish {expected}"));
        assert!(card.body.is_none());
    }
}

#[test]
fn invalid_or_oversized_results_never_disclose_attachments_or_invent_destinations() {
    for result in [
        "{".to_owned(),
        r#"{"files":[{"name":"test","size":0,"path":"/p/x\n"}]}"#.to_owned(),
        format!(
            r#"{{"files":[{{"name":"test","size":0,"path":"/p/x","data":"{}"}}]}}"#,
            "a".repeat(1024 * 1024)
        ),
    ] {
        let card = present("SendUserFile", r#"{"files":["x"]}"#, &result);
        assert!(card.actions.is_empty());
        assert!(card.body.is_none_or(|text| text == "test · 0 B"));
    }
}
