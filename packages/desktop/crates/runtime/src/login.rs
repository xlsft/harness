mod accounts;

use accounts::RecentAccounts;
use async_channel::{Receiver, Sender};
use harness_actions::{Command, Update};
use harness_auth::{Auth, Error, Upgrade, server_hint};
use harness_locales::{format_tt, tt};
use harness_platform::Preferences;

pub(super) enum Intent {
    Switch(String),
    Recover(&'static str),
}

pub(super) enum Outcome {
    Ready,
    Logout,
    Recheck,
    Closed,
}

pub(super) async fn prepare_switch(auth: &Auth, target: &str) -> Result<String, &'static str> {
    let address = harness_auth::switch_server(target).ok_or_else(|| tt("auth.server.invalid"))?;
    let policy = auth
        .machine()
        .await
        .map_err(|_| tt("auth.error.serverSettings"))?;
    if !policy.server_url.is_empty() {
        return Err(tt("settings.preferences.managed"));
    }
    // Remember the destination before logout. The one-shot request lives only in the worker.
    if let Ok(file) = Preferences::login_server(auth.isolated_home()) {
        let _ = file.write(&address);
    }
    Ok(address)
}

async fn session_status(auth: &Auth) -> Result<harness_auth::Status, &'static str> {
    auth.whoami()
        .await
        .map_err(|_| tt("auth.error.checkSession"))
}

pub(super) async fn authenticate(
    auth: &Auth,
    commands: &Receiver<Command>,
    updates: &Sender<Update>,
    intent: Option<Intent>,
) -> Result<Outcome, &'static str> {
    let status = session_status(auth).await?;
    let (mut switch, mut error) = match intent {
        Some(Intent::Switch(_)) if status.signed_in => {
            (None, Some(tt("auth.error.signOut").to_owned()))
        }
        Some(Intent::Switch(target)) => (Some(target), None),
        Some(Intent::Recover(reason)) => (None, Some(reason.to_owned())),
        None => (None, None),
    };
    if status.signed_in
        && let Some(message) = error.take()
        && updates.send(Update::Error(message)).await.is_err()
    {
        return Ok(Outcome::Closed);
    }
    if let Some(upgrade) = status.incompatible {
        return Ok(require_upgrade(upgrade, commands, updates).await);
    }
    if status.signed_in {
        let managed = !auth
            .machine()
            .await
            .is_ok_and(|policy| policy.server_url.is_empty());
        let recent = RecentAccounts::load(auth, &status, managed);
        if updates
            .send(Update::Accounts { recent, managed })
            .await
            .is_err()
        {
            return Ok(Outcome::Closed);
        }
        return Ok(Outcome::Ready);
    }
    // Unavailable or malformed preferences must not block manual sign-in.
    let preferences = Preferences::login_server(auth.isolated_home()).ok();
    let mut server = status
        .server
        .as_deref()
        .and_then(server_hint)
        .or_else(|| {
            let saved = preferences.as_ref()?.read::<String>().ok()??;
            server_hint(&saved)
        })
        .unwrap_or_default();
    loop {
        let policy = auth
            .machine()
            .await
            .map_err(|_| tt("auth.error.serverSettings"))?;
        let managed = !policy.server_url.is_empty();
        let requested = switch.take();
        let pending = requested.is_some() && !managed;
        if managed {
            server = server_hint(&policy.server_url).ok_or_else(|| tt("auth.server.invalid"))?;
        } else if let Some(target) = requested {
            server = target;
        }
        if updates
            .send(Update::SignedOut {
                server: server.clone(),
                managed,
                pending,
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
        if !pending {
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
        }

        // The form remembers the submitted destination even if verification fails or is cancelled.
        if let Some(file) = &preferences
            && let Some(address) = server_hint(&server)
        {
            let _ = file.write(&address);
        }
        let mut login = Box::pin(verify(auth, &server, updates));
        loop {
            tokio::select! {
                biased;
                command = commands.recv() => match command {
                    Ok(Command::CancelLogin) => {
                        // Release the credential lock before checking whether the sidecar
                        // committed the session just before its final event was cancelled.
                        drop(login);
                        let current = session_status(auth).await?;
                        if current.signed_in || current.incompatible.is_some() {
                            return Ok(Outcome::Recheck);
                        }
                        break;
                    },
                    Ok(_) => continue,
                    Err(_) => return Ok(Outcome::Closed),
                },
                result = &mut login => {
                    match result {
                        Ok(()) => return Ok(Outcome::Recheck),
                        Err(Error::Incompatible(upgrade)) => return Ok(require_upgrade(upgrade,commands,updates).await),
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

async fn require_upgrade(
    upgrade: Upgrade,
    commands: &Receiver<Command>,
    updates: &Sender<Update>,
) -> Outcome {
    let reason = format_tt(
        "auth.upgrade.reason",
        &[&upgrade.server_version, &upgrade.minimum, &upgrade.current],
    );
    match crate::prompt(commands, updates, Update::Upgrade(reason)).await {
        // An incompatible new server has no authority over a previously saved device.
        Some(Command::Logout) if upgrade.saved => Outcome::Logout,
        Some(Command::Logout) => Outcome::Recheck,
        _ => Outcome::Closed,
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
    use harness_actions::RecentAccount;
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
    async fn invalid_managed_server_is_never_exposed_to_the_form() {
        let (home, auth) = profile();
        fs::write(home.path().join("invalid_managed"), "").unwrap();
        let (commands, requests) = async_channel::bounded(1);
        commands.close();
        let (events, updates) = async_channel::bounded(1);
        assert!(matches!(
            authenticate(&auth, &requests, &events, None).await,
            Err(message) if message == tt("auth.server.invalid")
        ));
        assert!(updates.is_empty());
    }

    #[tokio::test]
    async fn successful_identity_stays_in_its_profile_after_logout() {
        let (home, auth) = profile();
        let (_other_home, other) = profile();
        let (_commands, requests) = async_channel::bounded(1);
        let (events, updates) = async_channel::bounded(1);
        fs::write(home.path().join("signed_in"), "").unwrap();
        assert!(matches!(
            authenticate(&auth, &requests, &events, None).await,
            Ok(Outcome::Ready)
        ));
        assert!(
            matches!(updates.try_recv().unwrap(), Update::Accounts { managed:false, recent } if recent.len()==1 && recent[0].email=="user@example.org")
        );
        auth.logout().await.unwrap();
        let accounts = Preferences::recent_accounts(auth.isolated_home())
            .unwrap()
            .read::<Vec<RecentAccount>>()
            .unwrap()
            .unwrap();
        assert_eq!(accounts.len(), 1);
        assert_eq!(accounts[0].server, "https://managed.test");
        assert_eq!(accounts[0].email, "user@example.org");
        assert!(
            Preferences::recent_accounts(other.isolated_home())
                .unwrap()
                .read::<Vec<RecentAccount>>()
                .unwrap()
                .is_none()
        );
    }

    #[tokio::test]
    async fn failed_switch_rechecks_the_old_account_without_starting_the_destination() {
        let (home, auth) = profile();
        let selected = prepare_switch(&auth, "wait.test").await.unwrap();
        let (commands, requests) = async_channel::bounded(1);
        commands.close();
        let (events, updates) = async_channel::bounded(4);
        fs::write(home.path().join("signed_in"), "").unwrap();
        for intent in [Intent::Recover("stop failed"), Intent::Switch(selected)] {
            assert!(matches!(
                authenticate(&auth, &requests, &events, Some(intent)).await,
                Ok(Outcome::Ready)
            ));
            assert!(matches!(updates.recv().await.unwrap(), Update::Error(_)));
            while let Ok(update) = updates.try_recv() {
                assert!(!matches!(
                    update,
                    Update::Code { .. } | Update::SignedOut { .. }
                ));
            }
        }
        auth.logout().await.unwrap();
        assert!(matches!(
            authenticate(
                &auth,
                &requests,
                &events,
                Some(Intent::Recover("sign-out failed"))
            )
            .await,
            Ok(Outcome::Closed)
        ));
        assert!(
            matches!(updates.recv().await.unwrap(), Update::SignedOut { pending: false, server, .. } if server == "https://wait.test")
        );
        assert!(
            matches!(updates.recv().await.unwrap(), Update::Error(message) if message == "sign-out failed")
        );
        assert!(!home.path().join("pid").exists());
    }

    #[tokio::test]
    async fn a_switch_starts_once_and_cancellation_returns_to_manual_login() {
        let (_home, auth) = profile();
        let destination = prepare_switch(&auth, "wait.test/").await.unwrap();
        assert_eq!(destination, "https://wait.test");
        let (commands, requests) = async_channel::bounded(1);
        let (events, updates) = async_channel::bounded(1);
        let window = async {
            assert!(
                matches!(updates.recv().await.unwrap(), Update::SignedOut { pending: true, managed: false, server } if server == destination)
            );
            assert!(matches!(updates.recv().await.unwrap(), Update::Code { .. }));
            commands.send(Command::CancelLogin).await.unwrap();
            assert!(
                matches!(updates.recv().await.unwrap(), Update::SignedOut { pending: false, managed: false, server } if server == destination)
            );
            commands.close();
        };
        let (result, ()) = timeout(Duration::from_secs(10), async {
            tokio::join!(
                authenticate(
                    &auth,
                    &requests,
                    &events,
                    Some(Intent::Switch(destination.clone()))
                ),
                window
            )
        })
        .await
        .unwrap();
        assert!(matches!(result, Ok(Outcome::Closed)));
    }

    #[tokio::test]
    async fn cancelling_a_switch_after_the_sidecar_commits_rechecks_before_manual_retry() {
        let (home, auth) = profile();
        fs::write(home.path().join("hold_after_commit"), "").unwrap();
        let target = prepare_switch(&auth, "managed.test").await.unwrap();
        let (commands, requests) = async_channel::bounded(1);
        let (events, updates) = async_channel::bounded(1);
        let window = async {
            assert!(matches!(
                updates.recv().await.unwrap(),
                Update::SignedOut { pending: true, .. }
            ));
            assert!(matches!(updates.recv().await.unwrap(), Update::Code { .. }));
            // Cancel after persistence but before the final signed_in event.
            while !home.path().join("signed_in").exists() {
                tokio::time::sleep(Duration::from_millis(10)).await;
            }
            commands.send(Command::CancelLogin).await.unwrap();
            commands.close();
        };
        let (outcome, ()) = timeout(Duration::from_secs(10), async {
            tokio::join!(
                authenticate(&auth, &requests, &events, Some(Intent::Switch(target))),
                window
            )
        })
        .await
        .unwrap();
        assert!(
            !matches!(
                updates.try_recv(),
                Ok(Update::SignedOut { pending: false, .. })
            ),
            "manual retry must not be offered over a committed session"
        );
        assert!(matches!(outcome, Ok(Outcome::Recheck | Outcome::Ready)));
    }

    #[tokio::test]
    async fn invalid_and_managed_switches_cannot_replace_the_last_destination() {
        let (home, auth) = profile();
        let target = prepare_switch(&auth, "first.test").await.unwrap();
        assert!(
            prepare_switch(&auth, "https://user@other.test")
                .await
                .is_err()
        );
        fs::write(home.path().join("managed"), "").unwrap();
        assert!(prepare_switch(&auth, "other.test").await.is_err());
        assert_eq!(
            Preferences::login_server(auth.isolated_home())
                .unwrap()
                .read::<String>()
                .unwrap(),
            Some(target.clone())
        );
        let (commands, requests) = async_channel::bounded(1);
        commands.close();
        let (events, updates) = async_channel::bounded(1);
        assert!(matches!(
            authenticate(&auth, &requests, &events, Some(Intent::Switch(target))).await,
            Ok(Outcome::Closed)
        ));
        assert!(
            matches!(updates.recv().await.unwrap(), Update::SignedOut { server, managed: true, pending: false } if server == "https://managed.test")
        );
    }

    #[tokio::test]
    async fn sidecar_server_precedes_a_saved_address_and_untrusted_storage_is_ignored() {
        let (home, auth) = profile();
        let preferences = Preferences::login_server(auth.isolated_home()).unwrap();
        preferences.write("https://saved.test").unwrap();
        let status = home.path().join("signed_out_server");
        fs::write(&status, "").unwrap();
        let (commands, requests) = async_channel::bounded(1);
        commands.close();
        let (events, updates) = async_channel::bounded(1);
        assert!(matches!(
            authenticate(&auth, &requests, &events, None).await,
            Ok(Outcome::Closed)
        ));
        assert!(
            matches!(updates.recv().await.unwrap(), Update::SignedOut { server, .. } if server == "https://selected.test/path")
        );
        fs::remove_file(status).unwrap();
        preferences
            .write("https://unsafe.test/?key=secret")
            .unwrap();
        assert!(matches!(
            authenticate(&auth, &requests, &events, None).await,
            Ok(Outcome::Closed)
        ));
        assert!(
            matches!(updates.recv().await.unwrap(), Update::SignedOut { server, .. } if server.is_empty())
        );
    }

    #[tokio::test]
    async fn failed_submission_restores_the_selected_server_without_restarting_login() {
        let (home, auth) = profile();
        let (commands, requests) = async_channel::bounded(1);
        let (events, updates) = async_channel::bounded(1);
        let window = async {
            assert!(matches!(
                updates.recv().await.unwrap(),
                Update::SignedOut { .. }
            ));
            commands
                .send(Command::Login("https://request.test".into()))
                .await
                .unwrap();
            assert!(matches!(
                updates.recv().await.unwrap(),
                Update::SignedOut { .. }
            ));
            assert!(matches!(updates.recv().await.unwrap(), Update::Error(_)));
            commands.close();
        };
        let (result, ()) = timeout(Duration::from_secs(10), async {
            tokio::join!(authenticate(&auth, &requests, &events, None), window)
        })
        .await
        .unwrap();
        assert!(matches!(result, Ok(Outcome::Closed)));

        let reopened = Auth::new(home.path().join("client"), "1.1.0").with_home(home.path());
        assert!(matches!(
            authenticate(&reopened, &requests, &events, None).await,
            Ok(Outcome::Closed)
        ));
        assert!(
            matches!(updates.recv().await.unwrap(), Update::SignedOut { server, managed: false, pending: false } if server == "https://request.test")
        );
        fs::write(home.path().join("managed"), "").unwrap();
        assert!(matches!(
            authenticate(&reopened, &requests, &events, None).await,
            Ok(Outcome::Closed)
        ));
        assert!(
            matches!(updates.recv().await.unwrap(), Update::SignedOut { server, managed: true, pending: false } if server == "https://managed.test")
        );
    }

    #[tokio::test]
    async fn cancelled_login_restores_the_form_and_keeps_the_entered_server() {
        let (_home, auth) = profile();
        let (commands, requests) = async_channel::bounded(2);
        let (events, updates) = async_channel::bounded(1);
        let window = async {
            assert!(matches!(
                updates.recv().await.unwrap(),
                Update::SignedOut { server, managed: false, pending: false } if server.is_empty()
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
                Update::SignedOut { server, managed: false, pending: false } if server == "https://wait.test"
            ));
            commands.close();
        };
        let (result, ()) = timeout(Duration::from_secs(10), async {
            tokio::join!(authenticate(&auth, &requests, &events, None), window)
        })
        .await
        .unwrap();
        assert!(matches!(result, Ok(Outcome::Closed)));
        assert!(!auth.whoami().await.unwrap().signed_in);
        assert_eq!(
            Preferences::login_server(auth.isolated_home())
                .unwrap()
                .read::<String>()
                .unwrap()
                .as_deref(),
            Some("https://wait.test")
        );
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
                Update::SignedOut { server, managed: true, pending: false } if server == "https://managed.test"
            ));
            assert!(matches!(
                updates.recv().await.unwrap(),
                Update::Code { code, .. } if code == "ABC"
            ));
        };
        let (result, ()) = timeout(Duration::from_secs(10), async {
            tokio::join!(authenticate(&auth, &requests, &events, None), window)
        })
        .await
        .unwrap();
        assert!(matches!(result, Ok(Outcome::Recheck)));
        assert_eq!(
            Preferences::login_server(auth.isolated_home())
                .unwrap()
                .read::<String>()
                .unwrap()
                .as_deref(),
            Some("https://managed.test")
        );
        assert!(matches!(
            authenticate(&auth, &requests, &events, None).await,
            Ok(Outcome::Ready)
        ));
    }

    #[tokio::test]
    async fn retry_never_authorizes_a_queued_logout_on_a_saved_upgrade() {
        let (home, auth) = profile();
        fs::write(home.path().join("upgrade"), "").unwrap();
        let (commands, requests) = async_channel::bounded(2);
        let (events, updates) = async_channel::bounded(2);
        let retry = async {
            assert!(matches!(updates.recv().await, Ok(Update::Offline(_))));
            commands.try_send(Command::Retry).unwrap();
            commands.try_send(Command::Logout).unwrap();
            commands.close();
        };
        let (command, ()) = tokio::join!(
            crate::prompt(&requests, &events, Update::Offline("offline".into())),
            retry
        );
        assert!(matches!(command, Some(Command::Retry)));
        let result = authenticate(&auth, &requests, &events, None).await;
        assert!(matches!(updates.try_recv(), Ok(Update::Upgrade(_))));
        assert!(matches!(result, Ok(Outcome::Closed)));
    }

    #[tokio::test]
    async fn stale_logout_during_backpressure_cannot_revoke_a_device() {
        for prompt in [
            Update::Offline("offline".into()),
            Update::Upgrade("upgrade".into()),
        ] {
            let (commands, requests) = async_channel::bounded(1);
            let (events, updates) = async_channel::bounded(1);
            events.try_send(Update::Connecting).unwrap();
            let window = async {
                commands.try_send(Command::Logout).unwrap();
                commands.close();
                assert!(matches!(updates.recv().await, Ok(Update::Connecting)));
                assert!(matches!(
                    updates.recv().await,
                    Ok(Update::Offline(_) | Update::Upgrade(_))
                ));
            };
            let (command, ()) =
                tokio::join!(biased; crate::prompt(&requests, &events, prompt), window);
            assert!(command.is_none());
        }
    }

    #[tokio::test]
    async fn offline_logout_can_be_retried_after_publication() {
        let (commands, requests) = async_channel::bounded(1);
        let (events, updates) = async_channel::bounded(1);
        let window = async {
            assert!(matches!(updates.recv().await, Ok(Update::Offline(_))));
            commands.try_send(Command::Logout).unwrap();
            commands.close();
        };
        let (command, ()) = tokio::join!(
            crate::prompt(&requests, &events, Update::Offline("offline".into())),
            window
        );
        assert!(matches!(command, Some(Command::Logout)));
    }

    #[tokio::test]
    async fn disconnect_revokes_only_an_incompatible_saved_device() {
        for saved in [false, true] {
            let (home, auth) = profile();
            if saved {
                fs::write(home.path().join("upgrade"), "").unwrap();
            }
            let (commands, requests) = async_channel::bounded(1);
            let (events, updates) = async_channel::bounded(1);
            let window = async {
                if !saved {
                    assert!(matches!(
                        updates.recv().await.unwrap(),
                        Update::SignedOut { .. }
                    ));
                    commands
                        .send(Command::Login("https://upgrade.test".into()))
                        .await
                        .unwrap();
                }
                assert!(matches!(updates.recv().await.unwrap(), Update::Upgrade(_)));
                commands.send(Command::Logout).await.unwrap();
            };
            let (result, ()) = timeout(Duration::from_secs(10), async {
                tokio::join!(authenticate(&auth, &requests, &events, None), window)
            })
            .await
            .unwrap();
            assert!(matches!(
                (saved, result),
                (true, Ok(Outcome::Logout)) | (false, Ok(Outcome::Recheck))
            ));
        }
    }
}
