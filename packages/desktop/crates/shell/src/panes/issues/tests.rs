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
