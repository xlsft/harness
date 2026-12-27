//! Artifact tickets remain on the sidecar connection that issued them.

use super::{Client, Error, UNARY_TIMEOUT, read_body};
use harness_wire::harness::{
    agent::v1::{CreateArtifactTicketRequest, CreateArtifactTicketResponse, library_service},
    library::v1::GetArtifactRequest,
};
use reqwest::{StatusCode, Url};
use tokio::time::timeout;

enum Content {
    Version(i32),
    Thumbnail,
}

impl Client {
    /// Fetch one artifact version. A zero version selects the current file.
    pub async fn artifact_content(&self, request: GetArtifactRequest) -> Result<Vec<u8>, Error> {
        self.artifact(
            CreateArtifactTicketRequest {
                artifact_id: request.id,
            },
            Content::Version(request.version),
        )
        .await
    }

    /// Read the catalog screenshot without loading or executing the page.
    pub async fn artifact_thumbnail(
        &self,
        request: CreateArtifactTicketRequest,
    ) -> Result<Vec<u8>, Error> {
        self.artifact(request, Content::Thumbnail).await
    }

    fn artifact_url(&self, id: &str, content: Content) -> Result<Url, Error> {
        let key = id.strip_prefix("art_").ok_or(Error::Endpoint)?;
        if !(1..=64).contains(&key.len()) || !key.bytes().all(|byte| byte.is_ascii_alphanumeric()) {
            return Err(Error::Endpoint);
        }
        let mut url = Url::parse(&format!("http://{}/artifacts/{id}", self.address))
            .map_err(|_| Error::Endpoint)?;
        match content {
            Content::Thumbnail => {
                url.query_pairs_mut().append_pair("thumbnail", "1");
            }
            Content::Version(0) => {}
            Content::Version(number) if number > 0 => {
                url.query_pairs_mut()
                    .append_pair("version", &number.to_string());
            }
            Content::Version(_) => return Err(Error::Protocol),
        }
        Ok(url)
    }

    async fn artifact(
        &self,
        request: CreateArtifactTicketRequest,
        content: Content,
    ) -> Result<Vec<u8>, Error> {
        let mut url = self.artifact_url(&request.artifact_id, content)?;
        let ticket: CreateArtifactTicketResponse = self
            .unary(library_service::CREATE_ARTIFACT_TICKET, request)
            .await?;
        if !ticket.available || ticket.ticket.is_empty() {
            return Err(Error::rpc("unavailable"));
        }
        url.query_pairs_mut().append_pair("ticket", &ticket.ticket);
        timeout(UNARY_TIMEOUT, async {
            // The GET authenticates only with its ticket. The client follows no redirects.
            let response = self.http.get(url).send().await?;
            if response.status() != StatusCode::OK {
                return Err(Error::http(response.status(), &[]));
            }
            Ok(read_body(response).await?.into())
        })
        .await?
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn destinations_are_bound_to_one_loopback_artifact_and_version() {
        let client = Client::new("http://127.0.0.1:1212", "token").unwrap();
        let base = "http://127.0.0.1:1212/artifacts/art_a1";
        for (kind, suffix) in [
            (Content::Version(0), ""),
            (Content::Version(7), "?version=7"),
            (Content::Thumbnail, "?thumbnail=1"),
        ] {
            let url = client.artifact_url("art_a1", kind).unwrap();
            assert_eq!(url.as_str(), format!("{base}{suffix}"));
        }
        for invalid in [
            "art_",
            "art_../x",
            "art_id?ticket=x",
            "art_id#x",
            "x",
            &format!("art_{}", "x".repeat(65)),
        ] {
            assert_eq!(
                client.artifact_url(invalid, Content::Thumbnail),
                Err(Error::Endpoint)
            );
        }
        assert_eq!(
            client.artifact_url("art_a1", Content::Version(-1)),
            Err(Error::Protocol)
        );
    }
}
