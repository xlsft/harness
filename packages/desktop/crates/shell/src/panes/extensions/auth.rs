use std::time::Duration;

use gpui::{Context, Timer};
use harness_locales::tt;
use harness_wire::harness::{
    agent::v1::{McpServerEntry, McpServerSource, McpServerState},
    mcp::v1::{
        AuthState, GetOAuthFlowRequest, Server, StartOAuthRequest, Transport,
        get_o_auth_flow_response::State,
    },
};

use super::Extensions;

const CONNECTOR_POLL: Duration = Duration::from_secs(2);

pub(super) fn connected(server: &Server) -> bool {
    server
        .auth
        .as_ref()
        .is_some_and(|auth| auth.state() == AuthState::Connected)
}

fn remote_account(entry: &McpServerEntry) -> Option<&Server> {
    if !matches!(
        entry.source(),
        McpServerSource::Account | McpServerSource::Org
    ) || matches!(
        entry.state(),
        McpServerState::Disabled | McpServerState::NeedsTrust
    ) {
        return None;
    }
    entry.server.as_ref().filter(|server| {
        !server.id.is_empty()
            && matches!(
                server.transport(),
                Transport::StreamableHttp | Transport::Sse | Transport::Ws
            )
    })
}

pub(super) fn can_sign_out(entry: &McpServerEntry) -> bool {
    remote_account(entry).is_some_and(connected)
}

pub(super) fn can_sign_in(entry: &McpServerEntry) -> bool {
    remote_account(entry)
        .is_some_and(|server| connected(server) || entry.state() == McpServerState::NeedsAuth)
}

impl Extensions {
    pub(super) fn sign_in(&mut self, server_id: String, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        let app = cx.to_async();
        self.save.clear();
        self.login.load_then(
            cx,
            |this| &mut this.login,
            async move {
                let flow = service
                    .start_oauth(StartOAuthRequest {
                        server_id,
                        ..Default::default()
                    })
                    .await?;
                let failed = tt("Could not sign in");
                if flow.flow_id.is_empty()
                    || !harness_links::browser_address(&flow.authorization_url)
                {
                    return Err(failed.to_owned());
                }
                app.update(|cx| cx.open_url(&flow.authorization_url))
                    .map_err(|_| failed.to_owned())?;
                // The server owns expiration. Changing the selection drops this entire task.
                loop {
                    Timer::after(CONNECTOR_POLL).await;
                    let status = service
                        .get_oauth_flow(GetOAuthFlowRequest {
                            flow_id: flow.flow_id.clone(),
                        })
                        .await?;
                    match status.state() {
                        State::Completed => return Ok(()),
                        State::Pending => {}
                        _ => return Err(failed.to_owned()),
                    }
                }
            },
            |this, cx| this.load(cx),
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::mcp::v1::AuthStatus;

    #[test]
    fn only_oauth_capable_servers_offer_login_and_revocation() {
        let mut entry = McpServerEntry {
            source: McpServerSource::Device as i32,
            state: McpServerState::NeedsAuth as i32,
            server: Some(Server {
                id: "remote".into(),
                transport: Transport::StreamableHttp as i32,
                ..Default::default()
            }),
            ..Default::default()
        };
        assert!(!can_sign_in(&entry));
        entry.source = McpServerSource::Account as i32;
        assert!(can_sign_in(&entry));
        assert!(!can_sign_out(&entry));
        entry.state = McpServerState::Ready as i32;
        entry.server.as_mut().unwrap().auth = Some(AuthStatus {
            state: AuthState::Connected as i32,
            ..Default::default()
        });
        assert!(can_sign_in(&entry));
        assert!(can_sign_out(&entry));
        entry.server.as_mut().unwrap().transport = Transport::Stdio as i32;
        assert!(!can_sign_in(&entry));
        assert!(!can_sign_out(&entry));
    }
}
