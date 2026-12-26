use super::{Route, filters::split_labels};
#[test]
fn routes_keep_workspace_and_card_selection_separate() {
    let route = Route::parse(Some("project/p/board/b"));
    assert_eq!(route.project, "p");
    assert_eq!(route.board, "b");
    assert_eq!(route.card, "");
    assert_eq!(Route::parse(Some("card/ABC-5")).card, "ABC-5");
    assert_eq!(Route::parse(Some("ABC-5")).card, "ABC-5");
}
#[test]
fn filters_preserve_order_and_remove_blank_and_duplicate_labels() {
    assert_eq!(
        split_labels("alpha, beta, alpha, ,urgent"),
        ["alpha", "beta", "urgent"]
    );
}

#[test]
fn movement_targets_only_editable_stages_and_carries_the_seen_version() {
    use super::actions::movement;
    use harness_wire::harness::library::v1::{Board, BoardStage, Card};
    let mut board = Board {
        can_edit: true,
        id: "b".into(),
        stages: vec![BoardStage {
            id: "s".into(),
            ..Default::default()
        }],
        ..Default::default()
    };
    let card = Card {
        id: "c".into(),
        board_id: "b".into(),
        version: 7,
        ..Default::default()
    };
    let request = movement(&card, &board, "s", "d").unwrap();
    assert_eq!(request.expected_version, 7);
    assert_eq!(request.before_card_id, "d");
    assert!(movement(&card, &board, "s", "c").is_none());
    assert!(movement(&card, &board, "unknown", "").is_none());
    board.can_edit = false;
    assert!(movement(&card, &board, "s", "").is_none());
}

#[test]
fn editing_only_clears_the_selected_metadata() {
    use harness_wire::harness::library::v1::Card;
    let card = Card {
        id: "id".into(),
        title: "title".into(),
        description: "note".into(),
        due_at: "2027-01-01".into(),
        labels: vec!["release".into()],
        assignee_ids: vec!["user".into()],
        ..Default::default()
    };
    let patch = super::editor::changes(&card, "title", "note", "", Vec::new());
    assert_eq!(patch.due_at.as_deref(), Some(""));
    assert!(patch.set_labels && patch.labels.is_empty());
    assert!(patch.title.is_none() && patch.description.is_none() && !patch.set_assignees);
}

#[test]
fn due_days_follow_the_legacy_utc_date_input_and_validate_leap_years() {
    assert_eq!(
        super::editor::due_time("2024-02-29").as_deref(),
        Some("2024-02-29T00:00:00.000Z")
    );
    assert_eq!(super::editor::due_time("2025-02-29"), None);
    assert_eq!(super::editor::due_time("").as_deref(), Some(""));
}
