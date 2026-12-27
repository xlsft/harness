//! Window-independent desktop controller. One worker owns the sidecar and connection.

mod connection;
mod eligibility;
mod host;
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
        let mut route = host::Route::default();
        let mut failure = None;
        let mut intent = None;
        loop {
            let result = if let Some(message) = failure.take() {
                Ok(prompt(commands, updates, Update::Offline(message)).await)
            } else {
                if updates.send(Update::Connecting).await.is_err() {
                    return;
                }
                self.connect(commands, updates, &mut route, intent.take())
                    .await
            };
            match result {
                Ok(None) => return,
                Ok(Some(Command::Retry)) => continue,
                Ok(Some(Command::SwitchHost(next))) => {
                    route.switch(next.clone());
                    if updates.send(Update::Host(next)).await.is_err() {
                        return;
                    }
                }
                Ok(Some(command @ (Command::Logout | Command::SwitchAccount(_)))) => {
                    match self.logout().await {
                        Ok(()) => {
                            route = host::Route::default();
                            if let Command::SwitchAccount(target) = command {
                                intent = Some(login::Intent::Switch(target));
                            }
                        }
                        Err(error) if matches!(command, Command::SwitchAccount(_)) => {
                            // The supervisor may have stopped. Recheck the actual account
                            // once and never automatically sign in to a rejected target.
                            intent = Some(login::Intent::Recover(error));
                        }
                        Err(error) => failure = Some(error.into()),
                    }
                }
                Ok(Some(_)) => unreachable!("only connection commands leave the session loop"),
                Err(message) => failure = Some(message.into()),
            }
        }
    }

    async fn logout(&mut self) -> Result<(), &'static str> {
        self.supervisor
            .stop()
            .map_err(|_| tt("runtime.agent.stopError"))?;
        self.auth
            .logout()
            .await
            .map_err(|_| tt("auth.error.signOut"))
    }

    async fn connect(
        &mut self,
        commands: &Receiver<Command>,
        updates: &Sender<Update>,
        route: &mut host::Route,
        intent: Option<login::Intent>,
    ) -> Result<Option<Command>, &'static str> {
        match login::authenticate(&self.auth, commands, updates, intent).await? {
            login::Outcome::Ready => {}
            login::Outcome::Logout => return Ok(Some(Command::Logout)),
            login::Outcome::Recheck => {
                *route = host::Route::default();
                return Ok(Some(Command::Retry));
            }
            login::Outcome::Closed => return Ok(None),
        }
        let endpoint = self
            .supervisor
            .endpoint()
            .map_err(|_| tt("runtime.agent.startError"))?;
        let local = Client::new(endpoint.url(), endpoint.token()).map_err(describe)?;
        let connection = Connection::new(local, self.registry.clone());
        let Some(active) = route.resolve(&connection.local).await? else {
            return connection
                .serve(&self.auth, commands, updates)
                .await
                .map_err(describe);
        };
        let local = connection.local.clone();
        let remote = Client::new(&active.url, &active.token).map_err(describe)?;
        tokio::select! {
            message = host::monitor(&local, &active) => Err(message),
            result = connection.with_host(remote).serve(&self.auth, commands, updates) => result.map_err(describe),
        }
    }
}

/// Only a command issued after the prompt was published may revoke the saved device.
/// Drain stale actions even while a full window queue blocks publication.
async fn prompt(
    commands: &Receiver<Command>,
    updates: &Sender<Update>,
    update: Update,
) -> Option<Command> {
    let offline = matches!(update, Update::Offline(_));
    let navigation =
        |command: &Command| offline && matches!(command, Command::Retry | Command::SwitchHost(_));
    let publish = updates.send(update);
    tokio::pin!(publish);
    let mut pending = None;
    loop {
        tokio::select! {
            biased;
            Ok(command) = commands.recv() => {
                if pending.is_none() && navigation(&command) {
                    pending = Some(command);
                }
            }
            result = &mut publish => {
                result.ok()?;
                break;
            }
        }
    }
    if pending.is_some() {
        return pending;
    }
    while let Ok(command) = commands.recv().await {
        if matches!(command, Command::Logout) || navigation(&command) {
            return Some(command);
        }
    }
    None
}

fn describe(error: Error) -> &'static str {
    match error {
        Error::Unauthenticated => tt("auth.session.expired"),
        Error::Timeout => tt("runtime.agent.timeout"),
        Error::Rpc { code } if code == "permission_denied" => tt("common.error.permissionDenied"),
        Error::Rpc { code } if code == "not_found" => tt("session.error.unavailable"),
        Error::Connection => tt("connection.error.closed"),
        _ => tt("runtime.agent.actionError"),
    }
}
