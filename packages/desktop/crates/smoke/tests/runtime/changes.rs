use harness_actions::Service;
use harness_wire::harness::agent::v1::{
    FileDiffStatus, GetSessionDiffRequest, ListCheckpointsRequest, RewindRequest,
    rewind_request::Mode,
};
use std::{fs, path::Path};

pub(super) async fn restore(service: &Service, id: &str, project: &Path) {
    let request = GetSessionDiffRequest {
        session_id: id.into(),
        ..Default::default()
    };
    let (diff, history) = tokio::try_join!(
        service.get_session_diff(request.clone()),
        service.list_checkpoints(ListCheckpointsRequest {
            session_id: id.into()
        }),
    )
    .unwrap();
    let change = diff
        .files
        .iter()
        .find(|file| file.display_path == "approved.txt")
        .expect("missing change after reconnect");
    assert_eq!(change.status(), FileDiffStatus::Added);
    assert_eq!((change.additions, change.deletions), (1, 0));
    assert!(
        diff.files
            .iter()
            .all(|file| file.display_path != "denied.txt")
    );
    assert!(!diff.version.is_empty());
    let conditional = GetSessionDiffRequest {
        if_none_match: diff.version,
        ..request
    };
    let cached = service.get_session_diff(conditional.clone()).await.unwrap();
    assert!(cached.not_modified && cached.files.is_empty());
    let checkpoint = history
        .checkpoints
        .iter()
        .find(|entry| entry.prompt_preview == "ide:write approved.txt hello")
        .expect("missing write checkpoint");
    assert!(checkpoint.has_code_changes);
    let result = service
        .rewind(RewindRequest {
            session_id: id.into(),
            checkpoint_id: checkpoint.id.clone(),
            mode: Mode::Code.into(),
            ..Default::default()
        })
        .await
        .unwrap()
        .result
        .unwrap();
    assert_eq!(result.mode(), Mode::Code);
    assert_eq!(result.checkpoint_id, checkpoint.id);
    assert_eq!((result.files_restored, result.files_skipped), (1, 0));
    assert!(!project.join("approved.txt").exists());
    assert_eq!(
        fs::read_to_string(project.join("notes.md")).unwrap(),
        "# Notes\n"
    );
    let refreshed = service.get_session_diff(conditional).await.unwrap();
    assert!(!refreshed.not_modified);
    assert!(
        refreshed
            .files
            .iter()
            .all(|file| file.display_path != "approved.txt")
    );
}
