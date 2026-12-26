//! Download only a user-selected artifact version to a user-selected destination.

use super::Gallery;
use crate::panes::file_actions::download;
use gpui::Context;
use harness_wire::harness::library::v1::{
    ArtifactVersion, GetArtifactRequest, GetArtifactResponse,
};

pub(super) fn selected(details: &GetArtifactResponse, number: i32) -> Option<&ArtifactVersion> {
    if number == 0 {
        return details.artifact.as_ref()?.current.as_ref();
    }
    details
        .versions
        .iter()
        .find(|version| version.number == number)
}

fn suggested_name(name: &str) -> &str {
    let name = name.rsplit(['/', '\\']).next().unwrap_or_default();
    if name.trim().is_empty()
        || name.starts_with('.')
        || name.contains(':')
        || name.chars().any(char::is_control)
    {
        return "artifact";
    }
    name
}

impl Gallery {
    pub(super) fn download(&mut self, id: &str, cx: &mut Context<Self>) {
        if self.busy() {
            return;
        }
        let Some(item) = self.artifact(id) else {
            return;
        };
        let Some(version) = (match &self.selection {
            Some(request) => self
                .details
                .data()
                .and_then(|details| selected(details, request.version)),
            None => item.current.as_ref(),
        }) else {
            return;
        };
        let request = GetArtifactRequest {
            id: id.to_owned(),
            version: version.number,
        };
        let name = version
            .r#ref
            .as_ref()
            .map(|file| file.name.as_str())
            .filter(|name| !name.is_empty())
            .unwrap_or(&item.title);
        let service = self.ctx.service.clone();
        let task = download(cx, suggested_name(name), async move {
            Ok((service.artifact_content(request).await?, true))
        });
        self.clear_feedback();
        self.download.load(cx, |this| &mut this.download, task);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::library::v1::Artifact;

    #[test]
    fn the_version_displayed_is_the_one_downloaded() {
        let version = |number| ArtifactVersion {
            number,
            ..Default::default()
        };
        let details = GetArtifactResponse {
            artifact: Some(Artifact {
                current: Some(version(4)),
                ..Default::default()
            }),
            versions: vec![version(4), version(2)],
            ..Default::default()
        };
        assert_eq!(selected(&details, 0).unwrap().number, 4);
        assert_eq!(selected(&details, 2).unwrap().number, 2);
        assert!(selected(&details, 3).is_none());
    }

    #[test]
    fn untrusted_names_cannot_suggest_a_directory_or_hidden_file() {
        assert_eq!(suggested_name("../x/test.pdf"), "test.pdf");
        assert_eq!(suggested_name(r"C:\folder\test.txt"), "test.txt");
        for value in ["", ".", "..", ".profile", "bad\nname", "bad:name"] {
            assert_eq!(suggested_name(value), "artifact");
        }
    }
}
