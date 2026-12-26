use harness_actions::Query;
use harness_shell::Command;
use harness_wire::harness::agent::v1::{FileDiff, GetSessionDiffResponse, ListDiffBasesResponse};

use super::replay::Replay;

pub const PATH: &str = "/repo/lib.rs";

pub fn next(app: &Replay) -> Query {
    let Ok(Command::Query(query)) = app.commands.try_recv() else {
        panic!("expected a Changes query");
    };
    query
}

pub fn bases() -> ListDiffBasesResponse {
    ListDiffBasesResponse {
        in_git: true,
        default_base_label: "main".into(),
        ..Default::default()
    }
}

pub fn listing() -> GetSessionDiffResponse {
    GetSessionDiffResponse {
        files: vec![FileDiff {
            path: PATH.into(),
            display_path: "lib.rs".into(),
            additions: 1,
            ..Default::default()
        }],
        version: "revision-1".into(),
        base_label: "main".into(),
        files_changed: 1,
        additions: 1,
        large: true,
        ..Default::default()
    }
}

pub fn patch() -> harness_wire::harness::agent::v1::GetSessionFileDiffResponse {
    use harness_wire::harness::agent::v1::{FileDiffHunk, GetSessionFileDiffResponse};
    let mut file = listing().files.pop().unwrap();
    file.hunks.push(FileDiffHunk {
        old_start: 1,
        new_start: 1,
        new_lines: 1,
        lines: vec!["+let x = 1;".into()],
        ..Default::default()
    });
    GetSessionFileDiffResponse { file: Some(file) }
}
