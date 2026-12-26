use harness_wire::harness::library::v1::{
    Artifact, ArtifactKind, ArtifactVersion, ArtifactVisibility, ListArtifactsResponse,
};

pub fn listing(mine: bool) -> ListArtifactsResponse {
    ListArtifactsResponse {
        artifacts: vec![Artifact {
            id: "report".into(),
            title: "Report".into(),
            mine,
            visibility: ArtifactVisibility::Shared.into(),
            kind: ArtifactKind::Text.into(),
            current: Some(ArtifactVersion {
                number: 2,
                ..Default::default()
            }),
            share_url: if mine {
                "https://example.invalid/artifact/report".into()
            } else {
                String::new()
            },
            ..Default::default()
        }],
        ..Default::default()
    }
}

pub fn navigation() -> harness_wire::harness::library::v1::OpenArtifactResponse {
    harness_wire::harness::library::v1::OpenArtifactResponse {
        url: "https://example.invalid/artifact/report?ticket=once".into(),
    }
}
