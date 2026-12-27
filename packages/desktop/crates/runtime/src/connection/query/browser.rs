//! Recover the selected browser without reselecting a session or replacing its pane.
use crate::reader::Shared;
use agent::v1::{CreateSessionRequest, CreateSessionResponse, SessionInfo};
use harness_transport::{Client, Error};
use harness_wire::harness::agent;

// The local OpenBrowser handler reserves not_found for a missing live session.
// Plain HTTP 404 maps to unimplemented. No server text crosses this boundary.
pub(super) fn browser_ticket(
    result: Result<agent::v1::OpenBrowserResponse, Error>,
) -> Result<Option<agent::v1::OpenBrowserResponse>, Error> {
    match result {
        Err(Error::Rpc { code }) if code == "not_found" => Ok(None),
        other => other.map(Some),
    }
}

fn local(info: &SessionInfo, id: &str) -> bool {
    !id.is_empty() && info.id == id && !info.remote && info.acp.is_none() && !info.archived
}

fn selected<T>(
    active: Option<&Shared>,
    id: &str,
    read: impl FnOnce(&SessionInfo) -> T,
) -> Option<T> {
    let session = active?.read().ok()?;
    if !session.writable() || session.id() != id {
        return None;
    }
    session.info().filter(|info| local(info, id)).map(read)
}

pub(super) fn eligible(active: Option<&Shared>, id: &str) -> bool {
    selected(active, id, |_| ()).is_some()
}

fn request(active: Option<&Shared>, id: &str) -> Result<CreateSessionRequest, Error> {
    selected(active, id, |info| CreateSessionRequest {
        resume_session_id: info.id.clone(),
        cwd: info.cwd.clone(),
        ..Default::default()
    })
    .ok_or(Error::Protocol)
}

fn accept(active: Option<&Shared>, id: &str, response: CreateSessionResponse) -> Result<(), Error> {
    if eligible(active, id)
        && response
            .session
            .as_ref()
            .is_some_and(|info| local(info, id))
    {
        Ok(())
    } else {
        Err(Error::Protocol)
    }
}

pub(super) async fn resume(
    client: &Client,
    active: Option<&Shared>,
    id: &str,
) -> Result<(), Error> {
    // The active reader owns session updates. An idempotent CreateSession only
    // reattaches its server-side session, without dispatching a navigation.
    let response = client.create_session(request(active, id)?).await?;
    accept(active, id, response)
}

#[cfg(test)]
mod tests {
    use super::*;
    use agent::v1::SubscribeResponse;
    use harness_session::Session;
    use std::sync::{Arc, RwLock};

    #[test]
    fn only_local_browser_not_found_allows_session_recovery() {
        let rpc = |code: &str| Error::Rpc { code: code.into() };
        assert_eq!(browser_ticket(Err(rpc("not_found"))), Ok(None));
        for error in [
            rpc("unimplemented"),
            rpc("permission_denied"),
            rpc("failed_precondition"),
            Error::Connection,
            Error::Unauthenticated,
        ] {
            assert!(browser_ticket(Err(error)).is_err());
        }
        let response = agent::v1::OpenBrowserResponse {
            ticket: "one-use".into(),
            ..Default::default()
        };
        assert_eq!(browser_ticket(Ok(response.clone())), Ok(Some(response)));
    }

    #[test]
    fn resume_uses_only_the_selected_local_session_and_validates_the_response() {
        let info = SessionInfo {
            id: "selected".into(),
            cwd: "/work".into(),
            ..Default::default()
        };
        let active = Arc::new(RwLock::new(Session::new("selected")));
        let apply = |info| {
            active.write().unwrap().apply(SubscribeResponse {
                session: Some(info),
                ..Default::default()
            });
        };
        let response = |info| CreateSessionResponse {
            session: Some(info),
        };
        let scope = Some(&active);
        assert!(request(scope, "selected").is_err());
        apply(info.clone());
        assert_eq!(
            request(scope, "selected").unwrap(),
            CreateSessionRequest {
                resume_session_id: info.id.clone(),
                cwd: info.cwd.clone(),
                ..Default::default()
            }
        );
        assert!(request(scope, "other").is_err());
        assert!(accept(scope, "selected", response(info.clone())).is_ok());
        assert!(accept(scope, "selected", Default::default()).is_err());
        assert!(
            accept(
                scope,
                "selected",
                response(SessionInfo {
                    id: "other".into(),
                    ..info.clone()
                })
            )
            .is_err()
        );
        for invalid in [
            SessionInfo {
                remote: true,
                remote_controllable: true,
                ..info.clone()
            },
            SessionInfo {
                acp: Some(Default::default()),
                ..info.clone()
            },
            SessionInfo {
                archived: true,
                ..info.clone()
            },
        ] {
            apply(invalid);
            assert!(request(scope, "selected").is_err());
            assert!(accept(scope, "selected", response(info.clone())).is_err());
        }
    }
}
