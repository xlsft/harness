//! The local sidecar owns the tunnels. A failed host stays selected until explicitly left.

use crate::describe;
use harness_locales::tt;
use harness_transport::Client;
use harness_wire::harness::agent::v1::{
    DisconnectSshHostRequest, DisconnectSshHostResponse, ListSshConnectionsRequest,
    ListSshConnectionsResponse, SshConnection, ssh_host_service,
};
use std::time::Duration;
use tokio::time::{sleep, timeout};

const HOST_CHECK_INTERVAL: Duration = Duration::from_secs(5);

#[derive(Default)]
pub(super) struct Route {
    selected: Option<String>,
    retiring: Option<String>,
}

impl Route {
    pub fn selected(&self) -> Option<&str> {
        self.selected.as_deref()
    }

    pub fn switch(&mut self, next: Option<String>) {
        if self.selected != next {
            self.retiring = std::mem::replace(&mut self.selected, next);
        }
    }

    pub async fn resolve(&mut self, local: &Client) -> Result<Option<SshConnection>, &'static str> {
        if let Some(id) = &self.retiring {
            timeout(
                HOST_CHECK_INTERVAL,
                local.unary::<DisconnectSshHostResponse>(
                    ssh_host_service::DISCONNECT_SSH_HOST,
                    DisconnectSshHostRequest { id: id.clone() },
                ),
            )
            .await
            .map_err(|_| tt("runtime.agent.timeout"))?
            .map_err(describe)?;
            self.retiring = None;
        }
        let Some(id) = self.selected() else {
            return Ok(None);
        };
        lookup(local, id).await.map(Some)
    }
}

fn select(response: ListSshConnectionsResponse, id: &str) -> Option<SshConnection> {
    let mut matches = response
        .connections
        .into_iter()
        .filter(|host| host.host_id == id);
    let host = matches.next()?;
    if id.is_empty() || matches.next().is_some() {
        return None;
    }
    Some(host)
}

async fn lookup(local: &Client, id: &str) -> Result<SshConnection, &'static str> {
    let response = timeout(
        HOST_CHECK_INTERVAL,
        local.unary::<ListSshConnectionsResponse>(
            ssh_host_service::LIST_SSH_CONNECTIONS,
            ListSshConnectionsRequest {},
        ),
    )
    .await
    .map_err(|_| tt("runtime.agent.timeout"))?
    .map_err(describe)?;
    select(response, id).ok_or_else(|| tt("connection.error.closed"))
}

// A replacement tunnel may reuse the same ID and port with new credentials.
pub(super) async fn monitor(local: &Client, active: &SshConnection) -> &'static str {
    loop {
        sleep(HOST_CHECK_INTERVAL).await;
        match lookup(local, &active.host_id).await {
            Ok(current) if current.url == active.url && current.token == active.token => {}
            Ok(_) => return tt("connection.error.closed"),
            Err(message) => return message,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconnect_keeps_the_target_and_only_an_explicit_switch_retires_it() {
        let mut route = Route::default();
        route.switch(Some("server".into()));
        route.switch(Some("server".into()));
        assert_eq!(route.selected(), Some("server"));
        assert!(route.retiring.is_none());
        route.switch(None);
        assert!(route.selected().is_none());
        assert_eq!(route.retiring.as_deref(), Some("server"));
    }

    #[test]
    fn ambiguous_or_missing_tunnels_never_resolve_to_another_host() {
        let mut response = ListSshConnectionsResponse::default();
        for id in ["other", "active", "", "other"] {
            response.connections.push(SshConnection {
                host_id: id.into(),
                ..Default::default()
            });
        }
        for invalid in ["", "missing", "other"] {
            assert!(select(response.clone(), invalid).is_none());
        }
        assert_eq!(select(response, "active").unwrap().host_id, "active");
    }
}
