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
