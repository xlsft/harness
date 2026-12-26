//! Window-independent desktop controller. One worker owns the sidecar and connection.

mod connection;
mod eligibility;
mod login;
mod reader;

use async_channel::{Receiver, Sender};
use connection::Connection;
use harness_actions::{Command, Update};
use harness_auth::Auth;
use harness_locales::tt;
use harness_platform::Supervisor;
use harness_transport::{Client, Error};
use harness_workspace::Registry;
use std::sync::Arc;

/// Version advertised to both the sign-in service and AgentService.
pub const DESKTOP_VERSION: &str = match option_env!("HARNESS_VERSION") {
    Some(version) if !version.is_empty() => version,
    _ => env!("CARGO_PKG_VERSION"),
};

/// The worker runs on a dedicated thread so blocking OS calls cannot stall GPUI.
pub struct Desktop {
    pub auth: Auth,
    pub supervisor: Supervisor,
    pub registry: Arc<Registry>,
}

impl Desktop {
    /// Stop the active subscription and reap the sidecar when the window closes.
    pub async fn run(mut self, commands: Receiver<Command>, updates: Sender<Update>) {
        tokio::select! {
            _ = updates.closed() => {}
            _ = self.drive(&commands, &updates) => {}
        }
    }

    async fn drive(&mut self, commands: &Receiver<Command>, updates: &Sender<Update>) {
        loop {
            if updates.send(Update::Connecting).await.is_err() {
                return;
            }
            let result = self.connect(commands, updates).await;
            let message = match result {
                Ok(None) => return,
                Ok(Some(Command::Retry)) => continue,
                Ok(Some(Command::Logout)) => {
                    if self.supervisor.stop().is_err() {
                        tt("Could not stop the agent")
                    } else if self.auth.logout().await.is_err() {
                        tt("Could not sign out")
                    } else {
                        continue;
                    }
                }
                Ok(Some(_)) => unreachable!("only connection commands leave the session loop"),
                Err(message) => message,
            };
            if updates.send(Update::Offline(message.into())).await.is_err() {
                return;
            }
            while let Ok(command) = commands.recv().await {
                if matches!(command, Command::Retry) {
                    break;
                }
            }
            if commands.is_closed() {
                return;
            }
        }
    }

    async fn connect(
        &mut self,
        commands: &Receiver<Command>,
        updates: &Sender<Update>,
    ) -> Result<Option<Command>, &'static str> {
        match login::authenticate(&self.auth, commands, updates).await? {
            login::Outcome::Ready => {}
            login::Outcome::Recheck => return Ok(Some(Command::Retry)),
            login::Outcome::Closed => return Ok(None),
        }
        let endpoint = self
            .supervisor
            .endpoint()
            .map_err(|_| tt("Could not start the agent"))?;
        let client = Client::new(endpoint.url(), endpoint.token()).map_err(describe)?;
        Connection::new(client, self.registry.clone())
            .serve(commands, updates)
            .await
            .map_err(describe)
    }
}

fn describe(error: Error) -> &'static str {
    match error {
        Error::Unauthenticated => tt("Sign in again to continue"),
        Error::Timeout => tt("The agent timed out"),
        Error::Rpc { code } if code == "permission_denied" => tt("Permission denied"),
        Error::Rpc { code } if code == "not_found" => tt("Session unavailable"),
        Error::Connection => tt("The connection closed"),
        _ => tt("The agent could not complete this action"),
    }
}
