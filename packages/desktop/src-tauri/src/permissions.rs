//! Carry working Computer Use grants across an in-app update. macOS can keep an
//! enabled switch for the old ad-hoc signature while rejecting the new build.
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fs;
use std::io::{self, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager};

#[derive(Deserialize, Serialize)]
pub(crate) struct Grants {
    accessibility: bool,
    screen_recording: bool,
}

#[derive(Deserialize, Serialize)]
struct Pending {
    version: String,
    grants: Grants,
}

// Use a fresh helper after a reset so preflight results cannot be cached across it.
fn helper(request: Value) -> io::Result<Value> {
    let path = std::env::current_exe()?.with_file_name("harness-computer-helper");
    let mut child = Command::new(path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    let sent = writeln!(child.stdin.take().unwrap(), "{request}");
    // The read-only probe returns one small line. A stuck privacy service must
    // not block installation. Interactive prompts can take as long as needed.
    if request["op"] == "permissions" {
        let deadline = Instant::now() + Duration::from_secs(5);
        while child.try_wait()?.is_none() {
            if Instant::now() >= deadline {
                child.kill()?;
                child.wait()?;
                return Err(io::ErrorKind::TimedOut.into());
            }
            std::thread::sleep(Duration::from_millis(25));
        }
    }
    let output = child.wait_with_output()?;
    sent?;
    if !output.status.success() {
        return Err(io::Error::other(output.status.to_string()));
    }
    let reply: Value = serde_json::from_slice(&output.stdout)?;
    if reply["ok"] != true {
        return Err(io::Error::other(format!(
            "computer helper: {}",
            reply["error"]
        )));
    }
    Ok(reply["result"].clone())
}

pub(crate) fn snapshot() -> io::Result<Grants> {
    let result = helper(json!({"op": "permissions"}))?;
    Ok(serde_json::from_value(result)?)
}

const FILE: &str = "computer-permissions-update.json";

pub(crate) fn save(app: &AppHandle, version: String, grants: Grants) -> io::Result<()> {
    let dir = app.path().app_config_dir().map_err(io::Error::other)?;
    fs::create_dir_all(&dir)?;
    fs::write(
        dir.join(FILE),
        serde_json::to_vec(&Pending { version, grants })?,
    )
}

fn restore(
    path: &Path,
    version: &str,
    check: impl FnOnce() -> io::Result<Grants>,
    mut request: impl FnMut(&'static str, &'static str) -> io::Result<()>,
) -> io::Result<()> {
    let data = match fs::read(path) {
        Err(e) if e.kind() == io::ErrorKind::NotFound => return Ok(()),
        result => result?,
    };
    // Only one launch may prompt, even if another instance starts or the user declines.
    fs::remove_file(path)?;
    let Pending {
        version: target,
        grants,
    } = serde_json::from_slice(&data)?;
    if target != version || !(grants.accessibility || grants.screen_recording) {
        return Ok(());
    }
    let current = check()?;
    for (lost, service, permission) in [
        (
            grants.accessibility && !current.accessibility,
            "Accessibility",
            "accessibility",
        ),
        (
            grants.screen_recording && !current.screen_recording,
            "ScreenCapture",
            "screen_recording",
        ),
    ] {
        if !lost {
            continue;
        }
        if let Err(e) = request(service, permission) {
            eprintln!("Could not renew {permission}: {e}");
        }
    }
    Ok(())
}

pub(crate) fn on_launch(app: &AppHandle) -> io::Result<()> {
    let path = app
        .path()
        .app_config_dir()
        .map_err(io::Error::other)?
        .join(FILE);
    restore(
        &path,
        &app.package_info().version.to_string(),
        snapshot,
        |service, permission| {
            let status = Command::new("/usr/bin/tccutil")
                .args(["reset", service, &app.config().identifier])
                .status()?;
            // macOS may already have dropped the record. Still request access.
            if !status.success() {
                eprintln!("Could not reset {service}: {status}");
            }
            helper(json!({"op":"request_permission", "permission":permission}))?;
            Ok(())
        },
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pending(name: &str, accessibility: bool, screen_recording: bool) -> std::path::PathBuf {
        let path =
            std::env::temp_dir().join(format!("harness-permissions-{}-{name}", std::process::id()));
        let data = Pending {
            version: "1.2.3-rc.1".into(),
            grants: Grants {
                accessibility,
                screen_recording,
            },
        };
        fs::write(&path, serde_json::to_vec(&data).unwrap()).unwrap();
        path
    }

    #[test]
    fn only_lost_grants_prompt_once() {
        for (name, before, now, expected) in [
            (
                "retained",
                (true, true),
                (true, false),
                vec![("ScreenCapture", "screen_recording")],
            ),
            (
                "denied",
                (true, false),
                (false, false),
                vec![("Accessibility", "accessibility")],
            ),
            ("unchanged", (true, true), (true, true), vec![]),
        ] {
            let path = pending(name, before.0, before.1);
            let mut calls = Vec::new();
            restore(
                &path,
                "1.2.3-rc.1",
                || {
                    Ok(Grants {
                        accessibility: now.0,
                        screen_recording: now.1,
                    })
                },
                |service, permission| {
                    calls.push((service, permission));
                    Ok(())
                },
            )
            .unwrap();
            assert_eq!(calls, expected);
            restore(&path, "1.2.3-rc.1", || panic!(), |_, _| panic!()).unwrap();
        }
    }

    #[test]
    fn wrong_version_and_empty_grants_skip_the_helper() {
        restore(
            &pending("stale", true, true),
            "1.2.3",
            || panic!(),
            |_, _| panic!(),
        )
        .unwrap();
        restore(
            &pending("none", false, false),
            "1.2.3-rc.1",
            || panic!(),
            |_, _| panic!(),
        )
        .unwrap();
    }

    #[test]
    fn failed_check_never_resets_permissions() {
        let path = pending("error", true, true);
        assert!(restore(
            &path,
            "1.2.3-rc.1",
            || Err(io::Error::other("helper unavailable")),
            |_, _| panic!()
        )
        .is_err());
    }

    #[test]
    fn one_failed_request_does_not_suppress_the_other_prompt() {
        let path = pending("both", true, true);
        let mut calls = Vec::new();
        restore(
            &path,
            "1.2.3-rc.1",
            || {
                Ok(Grants {
                    accessibility: false,
                    screen_recording: false,
                })
            },
            |service, _| {
                calls.push(service);
                Err(io::Error::other("reset failed"))
            },
        )
        .unwrap();
        assert_eq!(calls, ["Accessibility", "ScreenCapture"]);
    }
}
