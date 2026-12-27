use harness_wire::harness::agent::v1::{
    InboxAgent, InboxCount, InboxGroup, InboxItem, InboxQuestion, InboxRequest, ListInboxResponse,
    ProjectRun, SubagentState, inbox_request::Kind, respond_to_permission_request::Decision,
};

use super::{actions::Write, pages::Pages, text};

#[test]
fn pages_follow_group_priority_and_deduplicate_overlapping_cursors() {
    let mut pages = Pages::default();
    let item = |id: &str| InboxItem {
        session_id: id.into(),
        ..Default::default()
    };
    for (group, id) in [(InboxGroup::Running, "r"), (InboxGroup::Failed, "f")] {
        pages.add(
            group,
            ListInboxResponse {
                items: vec![item(id), item(id)],
                next_page_token: id.into(),
                counts: vec![InboxCount {
                    group: InboxGroup::Failed as i32,
                    total: 12,
                    unread: 7,
                }],
            },
        );
    }
    assert_eq!(pages.count(InboxGroup::Failed), (12, 7));
    assert_eq!(pages.len(None), 4);
    assert_eq!(pages.row(None, 0).unwrap(), (InboxGroup::Failed, None));
    assert_eq!(pages.row(None, 3).unwrap().1.unwrap().session_id, "r");
    assert_eq!(pages.next(None).unwrap().page_token, "f");
    assert_eq!(
        pages.next(Some(InboxGroup::Running)).unwrap().page_token,
        "r"
    );
    pages.add(
        InboxGroup::Failed,
        ListInboxResponse {
            items: vec![item("f"), item("g")],
            ..Default::default()
        },
    );
    assert_eq!(pages.len(Some(InboxGroup::Failed)), 3);
    assert_eq!(pages.row(None, 2).unwrap().1.unwrap().session_id, "g");
    assert_eq!(pages.next(None).unwrap().page_token, "r");
    assert!(pages.row(Some(InboxGroup::NeedsInput), 0).is_none());
}

#[test]
fn labels_prioritize_requests_failures_and_offline_devices() {
    let mut item = InboxItem {
        device_online: Some(false),
        remote: true,
        device_name: "Laptop".into(),
        error: "harness server error 503 (busy): Try later".into(),
        requests: vec![InboxRequest {
            kind: Kind::Plan as i32,
            ..Default::default()
        }],
        agents: vec![InboxAgent {
            name: "Builder".into(),
            state: SubagentState::Running as i32,
            ..Default::default()
        }],
        ..Default::default()
    };
    assert_eq!(text::line(&item), "A plan to approve");
    assert_eq!(text::device(&item), "Laptop, offline");
    item.requests.clear();
    assert_eq!(text::line(&item), "Try later");
    item.error = "Invalid X-API-Key".into();
    assert_eq!(text::line(&item), "The provider rejected the credentials.");
    item.error.clear();
    assert_eq!(text::line(&item), "Agent Builder running");
    item.device_online = None;
    assert_eq!(text::device(&item), "Laptop, closed");
}

#[test]
fn permission_alternatives_share_a_lock_and_obey_one_time_rules() {
    let mut item = InboxItem {
        session_id: "s".into(),
        requests: vec![InboxRequest {
            kind: Kind::Permission as i32,
            request_id: "p".into(),
            one_time_only: true,
            suggested_rules: vec!["Read(src/*)".into()],
            ..Default::default()
        }],
        open: true,
        unread: true,
        ..Default::default()
    };
    assert_eq!(Write::replies(&item).len(), 2);
    item.requests[0].one_time_only = false;
    let choices = Write::replies(&item);
    assert_eq!(choices.len(), 3);
    let Write::Permission(request) = &choices[1].1 else {
        panic!()
    };
    assert_eq!(request.decision(), Decision::AllowAlways);
    assert_eq!(request.rule, "Read(src/*)");
    assert!(
        choices
            .iter()
            .all(|(_, write)| write.lock(&item) == choices[0].1.lock(&item))
    );
    assert!(choices[0].1.lock(&item) != Write::mark(&item).lock(&item));
    let Write::Mark(read) = Write::mark(&item) else {
        panic!()
    };
    assert!(read.read);
    assert_eq!(read.session_ids, ["s"]);
    item.unread = false;
    let Write::Mark(unread) = Write::mark(&item) else {
        panic!()
    };
    assert!(!unread.read);
    item.open = false;
    assert!(Write::replies(&item).is_empty());
}

#[test]
fn quick_replies_exclude_multi_select_and_remote_project_runs() {
    let mut item = InboxItem {
        open: true,
        session_id: "s".into(),
        requests: vec![InboxRequest {
            kind: Kind::Question as i32,
            request_id: "q".into(),
            questions: vec![InboxQuestion {
                options: vec!["A".into(), "B".into()],
                ..Default::default()
            }],
            ..Default::default()
        }],
        ..Default::default()
    };
    let Write::Answer(answer) = &Write::replies(&item)[1].1 else {
        panic!()
    };
    assert_eq!(answer.answers[0].selected, ["B"]);
    item.requests[0].questions[0].multi_select = true;
    assert!(Write::replies(&item).is_empty());
    item.requests[0].kind = Kind::ProjectRun as i32;
    item.project_run = Some(ProjectRun {
        id: "run".into(),
        ..Default::default()
    });
    assert_eq!(Write::replies(&item).len(), 1);
    assert!(Write::stop(&item).is_some());
    item.remote = true;
    assert!(Write::replies(&item).is_empty());
    assert!(Write::stop(&item).is_none());
}

#[test]
fn repeated_empty_page_tokens_do_not_trigger_an_endless_reload() {
    let mut pages = Pages::default();
    for cursor in ["first", "second", "first"] {
        pages.add(
            InboxGroup::Failed,
            ListInboxResponse {
                next_page_token: cursor.into(),
                ..Default::default()
            },
        );
    }
    assert!(pages.next(None).is_none());
}

#[test]
fn live_changes_move_sessions_preserve_order_and_replace_counts() {
    use harness_wire::harness::agent::v1::InboxChange;
    let mut pages = Pages::default();
    let change = |id: &str, group: InboxGroup, unread, at: &str| InboxChange {
        item: Some(InboxItem {
            session_id: id.into(),
            group: group as i32,
            unread,
            attention_at: at.into(),
            ..Default::default()
        }),
        ..Default::default()
    };
    let group = InboxGroup::Failed;
    pages.apply(change("c", group, false, "04"), vec![]);
    pages.apply(change("b", group, true, "02"), vec![]);
    pages.apply(change("a", InboxGroup::Running, true, "01"), vec![]);
    pages.apply(change("d", group, true, "03"), vec![]);
    pages.apply(
        change("a", group, true, "02"),
        vec![InboxCount {
            group: group as i32,
            total: 4,
            unread: 3,
        }],
    );
    let ids: Vec<_> = (1..pages.len(None))
        .map(|i| pages.row(None, i).unwrap().1.unwrap().session_id.as_str())
        .collect();
    assert_eq!(ids, ["d", "a", "b", "c"]);
    assert_eq!(pages.count(group), (4, 3));
    assert_eq!(pages.len(Some(InboxGroup::Running)), 0);
    pages.apply(
        InboxChange {
            removed_session_id: "a".into(),
            ..Default::default()
        },
        vec![],
    );
    assert_eq!(pages.len(None), 4);
    assert_eq!(pages.row(None, 2).unwrap().1.unwrap().session_id, "b");
}

#[test]
fn a_live_item_beyond_the_loaded_prefix_waits_until_its_page_arrives() {
    use harness_wire::harness::agent::v1::InboxChange;
    let mut pages = Pages::default();
    let group = InboxGroup::Running;
    let item = |id: &str| InboxItem {
        session_id: id.into(),
        group: group as i32,
        ..Default::default()
    };
    pages.add(
        group,
        ListInboxResponse {
            items: vec![item("a")],
            next_page_token: "cursor".into(),
            ..Default::default()
        },
    );
    pages.apply(
        InboxChange {
            item: Some(item("b")),
            ..Default::default()
        },
        vec![],
    );
    assert_eq!(pages.len(None), 2);
    pages.add(
        group,
        ListInboxResponse {
            items: vec![item("b")],
            ..Default::default()
        },
    );
    assert_eq!(pages.len(None), 3);
    assert_eq!(pages.row(None, 2).unwrap().1.unwrap().session_id, "b");
}
