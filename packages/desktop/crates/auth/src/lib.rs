//! Native authentication through harness-client. Credentials stay in the sidecar.

use serde::{Deserialize, de::DeserializeOwned};
use std::{path::PathBuf, process::Stdio};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::Command,
    sync::Mutex,
};
use url::Url;

/// Desktop compatibility requirement reported by the selected server.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Upgrade {
    pub current: String,
    pub minimum: String,
    pub server_version: String,
    pub saved: bool,
}

/// The CLI reports signed-out and incompatible accounts as successful whoami calls.
#[derive(Deserialize)]
pub struct Status {
    pub signed_in: bool,
    pub server: Option<String>,
    pub email: Option<String>,
    pub name: Option<String>,
    pub role: Option<String>,
    pub device: Option<String>,
    pub incompatible: Option<Upgrade>,
}

/// Machine policy from the sidecar's platform-specific settings reader.
#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Machine {
    pub server_url: String,
    pub disable_updates: bool,
    pub update_mirror_url: String,
}

/// Map these outcomes to translated messages without exposing CLI output.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("could not communicate with harness-client")]
    Io(#[from] std::io::Error),
    #[error("invalid authentication response")]
    Protocol,
    #[error("authentication command failed")]
    Failed,
    #[error("device code expired")]
    Expired,
    #[error("access denied")]
    Denied,
    #[error("could not save credentials")]
    Save,
    #[error("could not request a device code")]
    Request,
    #[error("invalid server or verification URL")]
    InvalidUrl,
    #[error("desktop update required")]
    Incompatible(Upgrade),
    #[error("another authentication operation is in progress")]
    Busy,
}

#[derive(Deserialize)]
#[serde(tag = "event", rename_all = "snake_case")]
enum Event {
    Code {
        verification_uri: String,
        user_code: String,
    },
    SignedIn,
    Error {
        #[serde(default)]
        message: String,
        incompatible: Option<Upgrade>,
    },
}

/// Authentication for one desktop instance. Share it between windows.
pub struct Auth {
    sidecar: PathBuf,
    version: String,
    home: Option<PathBuf>,
    credentials: Mutex<()>,
}

impl Auth {
    /// Pass the installed desktop version to the sidecar's compatibility check.
    pub fn new(sidecar: impl Into<PathBuf>, version: impl Into<String>) -> Self {
        Self {
            sidecar: sidecar.into(),
            version: version.into(),
            home: None,
            credentials: Mutex::new(()),
        }
    }

    /// Use an isolated file-backed profile without inheriting a server or tokens.
    pub fn with_home(mut self, home: impl Into<PathBuf>) -> Self {
        self.home = Some(home.into());
        self
    }

    /// Return the explicit profile override for preferences scoped to this sidecar.
    pub fn isolated_home(&self) -> Option<&std::path::Path> {
        self.home.as_deref()
    }

    fn command(&self, action: &str) -> Command {
        let mut cmd = Command::new(&self.sidecar);
        cmd.arg(action)
            .env("HARNESS_DESKTOP_VERSION", &self.version)
            .env_remove("HARNESS_ACCESS_TOKEN")
            .env_remove("HARNESS_DEVICE_TOKEN")
            .env_remove("HARNESS_SERVER_URL")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .kill_on_drop(true);
        if let Some(home) = &self.home {
            cmd.env("HARNESS_HOME", home)
                .env("HARNESS_KEYRING", "0")
                .env("HARNESS_NO_SYNC", "1");
        }
        cmd
    }

    async fn read<T: DeserializeOwned>(&self, action: &str, args: &[&str]) -> Result<T, Error> {
        let output = self
            .command(action)
            .args(args)
            .arg("--json")
            .output()
            .await?;
        if !output.status.success() {
            return Err(Error::Failed);
        }
        serde_json::from_slice(&output.stdout).map_err(|_| Error::Protocol)
    }

    /// Return the current session, including any required upgrade.
    pub async fn whoami(&self) -> Result<Status, Error> {
        let _guard = self.credentials.try_lock().map_err(|_| Error::Busy)?;
        self.read("whoami", &[]).await
    }

    /// A nonempty server_url is the only server offered by the sign-in form.
    pub async fn machine(&self) -> Result<Machine, Error> {
        self.read("config", &["machine"]).await
    }

    /// Open the verified HTTP(S) link and display its code via the host callback.
    /// Drop the future to cancel the sidecar and discard subsequent events.
    pub async fn login(
        &self,
        server: &str,
        theme: Option<&str>,
        on_code: impl FnOnce(&str, &str),
    ) -> Result<(), Error> {
        let _guard = self.credentials.try_lock().map_err(|_| Error::Busy)?;
        let machine = self.machine().await?;
        let server = if machine.server_url.is_empty() {
            server
        } else {
            &machine.server_url
        };
        // The endpoint is visible in the process arguments. Device links belong only in the callback.
        let (server, base) = server_url(server).ok_or(Error::InvalidUrl)?;
        let mut child = self.command("login").args(["--json", server]).spawn()?;
        let stdout = child.stdout.take().ok_or(Error::Protocol)?;
        let mut lines = BufReader::new(stdout).lines();
        let mut prompt = Some(on_code);
        while let Some(line) = lines.next_line().await? {
            match serde_json::from_str(&line).map_err(|_| Error::Protocol)? {
                Event::Code {
                    verification_uri,
                    user_code,
                } => {
                    if user_code.trim().is_empty() || user_code.chars().any(char::is_control) {
                        return Err(Error::Protocol);
                    }
                    let uri = verification_url(&verification_uri, &base, theme)?;
                    prompt.take().ok_or(Error::Protocol)?(uri.as_str(), &user_code);
                }
                Event::SignedIn => {
                    return if child.wait().await?.success() {
                        Ok(())
                    } else {
                        Err(Error::Failed)
                    };
                }
                Event::Error {
                    message,
                    incompatible,
                } => {
                    if let Some(upgrade) = incompatible {
                        return Err(Error::Incompatible(upgrade));
                    }
                    // The CLI may append filesystem paths and server diagnostics.
                    return Err(match message.as_str() {
                        "device code expired" => Error::Expired,
                        "access denied" => Error::Denied,
                        reason if reason.starts_with("request device code:") => Error::Request,
                        reason if reason.starts_with("save credentials:") => Error::Save,
                        _ => Error::Failed,
                    });
                }
            }
        }
        Err(Error::Protocol)
    }

    /// Forget credentials after the host has stopped the running agent.
    pub async fn logout(&self) -> Result<(), Error> {
        let _guard = self.credentials.try_lock().map_err(|_| Error::Busy)?;
        if self
            .command("logout")
            .stdout(Stdio::null())
            .status()
            .await?
            .success()
        {
            Ok(())
        } else {
            Err(Error::Failed)
        }
    }
}

fn web_url(value: &str) -> Result<Url, Error> {
    let url = Url::parse(value).map_err(|_| Error::InvalidUrl)?;
    if !matches!(url.scheme(), "https" | "http")
        || !url.username().is_empty()
        || url.password().is_some()
    {
        return Err(Error::InvalidUrl);
    }
    Ok(url)
}

/// Validate a reusable server address without retaining credentials or device-link parameters.
pub fn server_hint(value: &str) -> Option<String> {
    server_url(value).map(|(address, _)| address.to_owned())
}

fn server_url(value: &str) -> Option<(&str, Url)> {
    // The URL parser may silently discard tabs or reinterpret backslashes as separators.
    if value.chars().any(|ch| ch.is_control() || ch == '\\') {
        return None;
    }
    let address = value.trim().trim_end_matches('/');
    let (scheme, location) = address.split_once("://")?;
    let authority = location.split('/').next()?;
    if authority.is_empty() || authority.contains('@') || address.contains(char::is_whitespace) {
        return None;
    }
    let url = web_url(address).ok()?;
    if !scheme.eq_ignore_ascii_case(url.scheme())
        || url.query().is_some()
        || url.fragment().is_some()
    {
        return None;
    }
    Some((address, url))
}

/// A deliberate account switch also accepts a bare host or host and port.
pub fn switch_server(input: &str) -> Option<String> {
    if input.contains("://") {
        return server_hint(input);
    }
    if input.contains(char::is_control) {
        return None;
    }
    server_hint(&format!("https://{}", input.trim()))
}

fn verification_url(uri: &str, base: &Url, theme: Option<&str>) -> Result<Url, Error> {
    let mut url = web_url(uri)?;
    // Identity providers may issue their own links. Only the selected Harness device page gets theme data.
    if let Some(theme) = theme.filter(|value| !value.is_empty() && value.len() <= 2048)
        && url.origin() == base.origin()
        && url.path().ends_with("/device")
        && url.fragment().is_none()
    {
        url.set_fragment(Some(&format!("harness-theme={theme}")));
    }
    Ok(url)
}

#[cfg(test)]
mod tests;
