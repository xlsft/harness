use async_channel::{Receiver, Sender};
use harness_actions::{Command, Update};
use harness_auth::{Auth, Error};
use harness_locales::tt;

pub(super) enum Outcome {
    Ready,
    Recheck,
    Closed,
}

pub(super) async fn authenticate(
    auth: &Auth,
    commands: &Receiver<Command>,
    updates: &Sender<Update>,
) -> Result<Outcome, &'static str> {
    let status = auth
        .whoami()
        .await
        .map_err(|_| tt("auth.error.checkSession"))?;
    if status.incompatible.is_some() {
        return Err(tt("auth.version.updateRequired"));
    }
    if status.signed_in {
        return Ok(Outcome::Ready);
    }
    let mut server = status.server.unwrap_or_default();
    let mut error = None;
    loop {
        let policy = auth
            .machine()
            .await
            .map_err(|_| tt("auth.error.serverSettings"))?;
        let managed = !policy.server_url.is_empty();
        if managed {
            server = policy.server_url;
        }
        if updates
            .send(Update::SignedOut {
                server: server.clone(),
                managed,
            })
            .await
            .is_err()
        {
            return Ok(Outcome::Closed);
        }
        if let Some(message) = error.take()
            && updates.send(Update::Error(message)).await.is_err()
        {
            return Ok(Outcome::Closed);
        }
        loop {
            match commands.recv().await {
                Ok(Command::Login(input)) => {
                    if !managed {
                        server = input;
                    }
                    break;
                }
                Ok(_) => continue,
                Err(_) => return Ok(Outcome::Closed),
            }
        }

        let login = verify(auth, &server, updates);
        tokio::pin!(login);
        loop {
            tokio::select! {
                biased;
                command = commands.recv() => match command {
                    Ok(Command::CancelLogin) => break,
                    Ok(_) => continue,
                    Err(_) => return Ok(Outcome::Closed),
                },
                result = &mut login => {
                    match result {
                        Ok(()) => return Ok(Outcome::Recheck),
                        Err(Error::Incompatible(_)) => return Err(tt("auth.version.updateRequired")),
                        Err(reason) => error = Some(match reason {
                            Error::Expired => tt("auth.error.expired"),
                            Error::Denied => tt("auth.error.denied"),
                            Error::Save => tt("auth.error.save"),
                            Error::Request => tt("auth.error.deviceRequest"),
                            _ => tt("auth.error.signIn"),
                        }.into()),
                    }
                    break;
                }
            }
        }
    }
}

async fn verify(auth: &Auth, server: &str, updates: &Sender<Update>) -> Result<(), Error> {
    // The synchronous callback runs once. Forward its result asynchronously so a full
    // window queue cannot lose a device code or block cancellation on the worker.
    let (prompt, code) = async_channel::bounded(1);
    let login = auth.login(server, None, move |uri, code| {
        prompt
            .try_send(Update::Code {
                uri: uri.into(),
                code: code.into(),
            })
            .expect("one prompt per device login");
    });
    let forward = async {
        if let Ok(update) = code.recv().await {
            let _ = updates.send(update).await;
        }
    };
    tokio::join!(login, forward).0
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::{fs, os::unix::fs::PermissionsExt, time::Duration};
    use tempfile::TempDir;
    use tokio::time::timeout;

    fn profile() -> (TempDir, Auth) {
        let home = tempfile::tempdir().unwrap();
        let script = home.path().join("client");
        fs::write(
            &script,
            include_bytes!("../../auth/test/fixtures/client.sh"),
        )
        .unwrap();
        fs::set_permissions(&script, fs::Permissions::from_mode(0o700)).unwrap();
        let auth = Auth::new(script, "1.1.0").with_home(home.path());
        (home, auth)
    }

    #[tokio::test]
    async fn cancelled_login_restores_the_form_and_keeps_the_entered_server() {
        let (_home, auth) = profile();
        let (commands, requests) = async_channel::bounded(2);
        let (events, updates) = async_channel::bounded(1);
        let window = async {
            assert!(matches!(
                updates.recv().await.unwrap(),
                Update::SignedOut { server, managed: false } if server.is_empty()
            ));
            commands
                .send(Command::Login("https://wait.test".into()))
                .await
                .unwrap();
            commands.send(Command::Deselect).await.unwrap();
            assert!(matches!(
                updates.recv().await.unwrap(),
                Update::Code { uri, code } if uri == "https://wait.test/device" && code == "ABC"
            ));
            commands.send(Command::CancelLogin).await.unwrap();
            assert!(matches!(
                updates.recv().await.unwrap(),
                Update::SignedOut { server, managed: false } if server == "https://wait.test"
            ));
            commands.close();
        };
        let (result, ()) = timeout(Duration::from_secs(10), async {
            tokio::join!(authenticate(&auth, &requests, &events), window)
        })
        .await
        .unwrap();
        assert!(matches!(result, Ok(Outcome::Closed)));
        assert!(!auth.whoami().await.unwrap().signed_in);
    }

    #[tokio::test]
    async fn managed_login_delivers_a_code_even_when_the_window_queue_is_full() {
        let (home, auth) = profile();
        fs::write(home.path().join("managed"), "").unwrap();
        let (commands, requests) = async_channel::bounded(1);
        let (events, updates) = async_channel::bounded(1);
        commands
            .send(Command::Login("https://other.test".into()))
            .await
            .unwrap();
        let window = async {
            while !home.path().join("signed_in").exists() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            assert!(matches!(
                updates.recv().await.unwrap(),
                Update::SignedOut { server, managed: true } if server == "https://managed.test"
            ));
            assert!(matches!(
                updates.recv().await.unwrap(),
                Update::Code { code, .. } if code == "ABC"
            ));
        };
        let (result, ()) = timeout(Duration::from_secs(10), async {
            tokio::join!(authenticate(&auth, &requests, &events), window)
        })
        .await
        .unwrap();
        assert!(matches!(result, Ok(Outcome::Recheck)));
        assert!(matches!(
            authenticate(&auth, &requests, &events).await,
            Ok(Outcome::Ready)
        ));
    }

    #[tokio::test]
    async fn an_upgrade_required_before_a_code_is_reported_to_the_window() {
        let (_home, auth) = profile();
        let (commands, requests) = async_channel::bounded(1);
        let (events, _updates) = async_channel::bounded(1);
        commands
            .send(Command::Login("https://upgrade.test".into()))
            .await
            .unwrap();
        let result = timeout(
            Duration::from_secs(10),
            authenticate(&auth, &requests, &events),
        )
        .await
        .unwrap();
        assert!(matches!(result, Err(message) if message == tt("auth.version.updateRequired")));
    }
}
