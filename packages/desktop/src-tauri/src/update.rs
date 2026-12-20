//! The app's own updates: checks signed channel metadata (stable.json or prerelease.json) and, on the user's word, downloads
//! user's word downloads and installs it. The plugin verifies the download against the configured public key before it
//! touches the installed app, and the sidecar comes along, being inside the bundle. Restarting is a separate step, so the
//! user decides when running work stops (lib/desktop.ts in the ui package warns first).

use serde::Serialize;
use tauri::{AppHandle, Manager, State};
use tauri_plugin_updater::UpdaterExt;

use crate::Shell;

#[derive(Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum Check {
    /// This build can't update: a development build, or a release built without the updater key.
    Unavailable {
        reason: String,
        current: String,
    },
    UpToDate {
        current: String,
    },
    /// A newer release exists, above the maximum version the organization's managed policy allows: not offered.
    Held {
        current: String,
        version: String,
        max: String,
    },
    Available {
        current: String,
        version: String,
        notes: String,
    },
}

/// Whether the policy's maximum holds a release back. A maximum that isn't a version holds nothing, like the client's.
fn held_back(version: &str, max: &str) -> bool {
    let parse = |v: &str| semver::Version::parse(v.trim().trim_start_matches('v')).ok();
    match (parse(version), parse(max)) {
        (Some(v), Some(m)) => v > m,
        _ => false,
    }
}

/// Why this build can't update, if so. An empty pubkey is the state of the repository until the release key is generated
/// (docs/release.md): the app builds and runs, and says so in Settings → About, while a release refuses to build. An
/// administrator can turn updates off (disableUpdates), for machines that get new versions as a package.
fn unavailable(pubkey: &str, debug: bool, disabled_by_policy: bool) -> Option<String> {
    if debug {
        Some("development build".into())
    } else if pubkey.trim().is_empty() {
        Some("built without an update key".into())
    } else if disabled_by_policy {
        Some("updates are turned off by your administrator".into())
    } else {
        None
    }
}

fn channel_file(channel: &str) -> &'static str {
    if channel.trim() == "prerelease" {
        "prerelease.json"
    } else {
        "stable.json"
    }
}

/// The selected channel metadata on GitHub or an update mirror. Downloads are still verified against the release key.
fn update_endpoint(mirror: &str, channel: &str) -> String {
    let base = mirror.trim().trim_end_matches('/');
    let base = if base.is_empty() {
        "https://github.com/xlsft/harness/releases/latest/download"
    } else {
        base
    };
    format!("{base}/{}", channel_file(channel))
}

fn configured_pubkey(app: &AppHandle) -> String {
    app.config()
        .plugins
        .0
        .get("updater")
        .and_then(|c| c.get("pubkey"))
        .and_then(|k| k.as_str())
        .unwrap_or("")
        .to_string()
}

/// Whether a newer release exists. Finding none is an answer; failing to look is an error the UI keeps quiet about.
/// max_version is the managed policy's maximum client version as the client merged it (UserPreferences), "" for none: the
/// app is never offered a release above it. Only the newest release is published to the updater, so one above the maximum
/// means no update here; `harness-client update` can still install the maximum itself.
#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    shell: State<'_, Shell>,
    max_version: Option<String>,
    release_channel: Option<String>,
) -> Result<Check, String> {
    let current = app.package_info().version.to_string();
    let machine = crate::machine();
    if let Some(reason) = unavailable(
        &configured_pubkey(&app),
        cfg!(debug_assertions),
        machine.disable_updates,
    ) {
        return Ok(Check::Unavailable { reason, current });
    }
    let endpoint = update_endpoint(
        &machine.update_mirror_url,
        &release_channel.unwrap_or_default(),
    );
    let url = endpoint
        .parse()
        .map_err(|e| format!("update endpoint: {e}"))?;
    let updater = app
        .updater_builder()
        .endpoints(vec![url])
        .map_err(|e| e.to_string())?
        .build()
        .map_err(|e| e.to_string())?;
    let update = updater.check().await.map_err(|e| e.to_string())?;
    let max = max_version.unwrap_or_default();
    if let Some(u) = update.as_ref().filter(|u| held_back(&u.version, &max)) {
        let check = Check::Held {
            current,
            version: u.version.clone(),
            max: max.trim().trim_start_matches('v').to_string(),
        };
        *shell.update.lock().unwrap() = None;
        return Ok(check);
    }
    let check = match &update {
        Some(u) => Check::Available {
            current,
            version: u.version.clone(),
            notes: u.body.clone().unwrap_or_default(),
        },
        None => Check::UpToDate { current },
    };
    *shell.update.lock().unwrap() = update;
    Ok(check)
}

/// Downloads, verifies and installs the update the last check found. The running app keeps running from memory until
/// update_restart.
#[tauri::command]
pub async fn update_install(_app: AppHandle, shell: State<'_, Shell>) -> Result<(), String> {
    let update = shell
        .update
        .lock()
        .unwrap()
        .clone()
        .ok_or("no update to install")?;
    let bytes = update
        .download(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    let grants = crate::permissions::snapshot();
    update.install(bytes).map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    if let Err(e) = grants.and_then(|g| crate::permissions::save(&_app, update.version, g)) {
        eprintln!("Could not save Computer Use permissions: {e}");
    }
    *shell.update.lock().unwrap() = None;
    Ok(())
}

/// Restarts into the installed update. The user has been asked by now, so the quit guard stands aside.
#[tauri::command]
pub fn update_restart(app: AppHandle) {
    let shell = app.state::<Shell>();
    shell
        .quit_confirmed
        .store(true, std::sync::atomic::Ordering::SeqCst);
    crate::stop_serve(&shell);
    app.restart();
}

#[cfg(test)]
#[path = "update_tests.rs"]
mod tests;
