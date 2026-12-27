use super::{
    comparison::{branch, commit},
    file::{Review, message, patch},
};
use harness_wire::harness::agent::v1::{DiffBaseKind, FileDiff, FileDiffHunk, FileDiffStatus};

#[test]
fn comparison_keeps_branch_names_distinct_from_commit_hashes() {
    let branch = branch("origin/main");
    assert_eq!(branch.kind(), DiffBaseKind::Ref);
    assert_eq!(branch.r#ref, "origin/main");
    assert!(branch.sha.is_empty());
    let commit = commit("beef1234");
    assert_eq!(commit.kind(), DiffBaseKind::Commit);
    assert_eq!(commit.sha, "beef1234");
    assert!(commit.r#ref.is_empty());
}

#[test]
fn viewed_collapses_even_normal_patches_and_unviewed_opens_large_ones() {
    let mut review = Review::default();
    assert!(review.collapsed(true));
    assert!(!review.collapsed(false));
    review.toggle_viewed();
    assert!(review.collapsed(false));
    review.toggle_viewed();
    assert!(!review.collapsed(true));
}

#[test]
fn binary_documents_renames_and_oversized_files_explain_missing_content() {
    let mut file = FileDiff {
        path: "/src/report.DOCX".into(),
        binary: true,
        ..Default::default()
    };
    assert_eq!(
        message(&file),
        Some("Document that cannot be compared by content")
    );
    file.path = "/src/main".into();
    assert_eq!(message(&file), Some("Binary file"));
    file.binary = false;
    file.too_large = true;
    assert_eq!(message(&file), Some("Too large to show"));
    file.too_large = false;
    file.status = FileDiffStatus::Renamed.into();
    assert_eq!(message(&file), Some("Renamed, no line changes"));
}

#[gpui::test]
fn mounted_patch_reuses_the_projection_until_either_snapshot_changes(
    cx: &mut gpui::TestAppContext,
) {
    use gpui::{Context, EntityId, IntoElement, Render, Window, div};

    #[derive(Default)]
    struct Row {
        file: FileDiff,
        listing: u64,
        lazy: u64,
        projection: Option<EntityId>,
    }

    impl Render for Row {
        fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            let cached =
                super::file::mounted_patch(&self.file, 0, self.listing, self.lazy, window, cx);
            assert_eq!(cached.read(cx).as_ref().unwrap().line_count(), 2_000);
            self.projection = Some(cached.entity_id());
            div()
        }
    }

    let (row, cx) = cx.add_window_view(|_, _| Row {
        file: FileDiff {
            hunks: vec![FileDiffHunk {
                new_start: 1,
                new_lines: 2_000,
                lines: vec!["+line".into(); 2_000],
                ..Default::default()
            }],
            ..Default::default()
        },
        ..Default::default()
    });
    let mut draw = |listing, lazy| {
        row.update(cx, |row, cx| {
            row.listing = listing;
            row.lazy = lazy;
            row.projection = None;
            cx.notify();
        });
        cx.run_until_parked();
        row.read_with(cx, |row, _| row.projection.unwrap())
    };
    let first = draw(1, 0);
    assert_eq!(draw(1, 0), first);
    let loaded = draw(1, 1);
    assert_ne!(loaded, first);
    assert_eq!(draw(1, 1), loaded);
    assert_ne!(draw(2, 1), loaded);
}

#[test]
fn file_diff_preserves_wire_coordinates_and_complete_copy_text() {
    let file = FileDiff {
        hunks: vec![FileDiffHunk {
            old_start: 4,
            old_lines: 1,
            new_start: 6,
            new_lines: 2,
            header: "fn main()".into(),
            lines: vec!["-old".into(), "+new".into(), "+last".into()],
        }],
        ..Default::default()
    };
    assert_eq!(message(&file), None);
    let diff = patch(&file).unwrap();
    assert_eq!(diff.line_count(), 3);
    assert_eq!(
        diff.to_string(),
        "@@ -4,1 +6,2 @@ fn main()\n-old\n+new\n+last\n"
    );
}
