//! Native file and process boundaries for the desktop.

#[cfg(target_os = "macos")]
mod microphone;
#[cfg(target_os = "macos")]
mod playback;
mod preferences;
mod reveal;

#[cfg(target_os = "macos")]
pub use microphone::Microphone;
#[cfg(target_os = "macos")]
pub use playback::Playback;
pub use preferences::Preferences;
pub use reveal::resolve_reveal_path;

use std::io::{self, BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

/// Read the accessibility preference at the start of a native transition.
pub fn reduce_motion() -> bool {
    #[cfg(target_os = "macos")]
    {
        unsafe extern "C" {
            fn harness_reduce_motion() -> bool;
        }
        // SAFETY: The AppKit getter takes no pointers and keeps no callbacks.
        unsafe { harness_reduce_motion() }
    }
    #[cfg(not(target_os = "macos"))]
    {
        // Leave optional motion disabled until the host supplies a preference.
        true
    }
}

const START_TIMEOUT: Duration = Duration::from_secs(15);
const START_OUTPUT_LIMIT: u64 = 64 * 1024;
const STOP_TIMEOUT: Duration = Duration::from_secs(2);
const STOP_INTERVAL: Duration = Duration::from_millis(20);

/// A single app's sidecar. Call its blocking operations on the host worker.
pub struct Supervisor {
    binary: PathBuf,
    home: Option<PathBuf>,
    running: Option<Running>,
}

struct Running {
    child: Child,
    endpoint: Endpoint,
}

/// Private credentials for one listener lifetime. Deliberately excludes Debug and serialization.
pub struct Endpoint {
    url: String,
    token: String,
}

impl Endpoint {
    /// Returns the loopback HTTP origin selected by the child.
    pub fn url(&self) -> &str {
        &self.url
    }

    /// Returns the bearer credential for the transport's authorization header.
    pub fn token(&self) -> &str {
        &self.token
    }
}

impl Supervisor {
    /// Prepare a trusted harness-client executable without starting it.
    pub fn new(binary: impl Into<PathBuf>) -> Self {
        Self {
            binary: binary.into(),
            home: None,
            running: None,
        }
    }

    /// Isolate client data in a dedicated home without using the OS keyring.
    pub fn with_home(mut self, home: impl Into<PathBuf>) -> Self {
        self.home = Some(home.into());
        self
    }

    /// Reuse the live listener or start a new one with fresh credentials after an exit.
    pub fn endpoint(&mut self) -> io::Result<&Endpoint> {
        if let Some(running) = &mut self.running
            && running.child.try_wait()?.is_some()
        {
            self.running = None;
        }
        if self.running.is_none() {
            self.running = Some(self.start(START_TIMEOUT)?);
        }
        Ok(&self.running.as_ref().expect("sidecar started").endpoint)
    }

    fn command(&self, token: &str) -> Command {
        let mut command = Command::new(&self.binary);
        command
            .args(["serve", "--listen", "127.0.0.1:0"])
            // bootstrap.Tokens prioritizes environment credentials over the account checked by whoami.
            .env_remove("HARNESS_ACCESS_TOKEN")
            .env_remove("HARNESS_DEVICE_TOKEN")
            .env_remove("HARNESS_SERVER_URL")
            .env("HARNESS_EXIT_WITH_PARENT", "1")
            .env("HARNESS_EXIT_WITH_STDIN", "1")
            .env("HARNESS_AGENT_CORS_ORIGINS", "harness://localhost")
            .env("HARNESS_AGENT_TOKEN", token)
            .stdin(Stdio::piped())
            .stdout(Stdio::null())
            .stderr(Stdio::piped());
        if let Some(home) = &self.home {
            command
                .env("HARNESS_HOME", home)
                .env("HARNESS_KEYRING", "0")
                .env("HARNESS_NO_SYNC", "1");
        }
        command
    }

    fn start(&self, timeout: Duration) -> io::Result<Running> {
        let mut bytes = [0u8; 32];
        getrandom::fill(&mut bytes).map_err(io::Error::other)?;
        let token: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
        let mut child = self.command(&token).spawn()?;
        match wait_for_listener(&mut child, timeout) {
            Ok(url) => Ok(Running {
                child,
                endpoint: Endpoint { url, token },
            }),
            Err(error) => {
                terminate(&mut child)?;
                Err(error)
            }
        }
    }

    /// Close stdin to request graceful shutdown. Reap the process before returning.
    pub fn stop(&mut self) -> io::Result<()> {
        if let Some(running) = &mut self.running {
            drop(running.child.stdin.take());
            let deadline = Instant::now() + STOP_TIMEOUT;
            while running.child.try_wait()?.is_none() {
                if Instant::now() >= deadline {
                    terminate(&mut running.child)?;
                    break;
                }
                thread::sleep(STOP_INTERVAL);
            }
            self.running = None;
        }
        Ok(())
    }
}

impl Drop for Supervisor {
    fn drop(&mut self) {
        if let Err(error) = self.stop() {
            eprintln!("Could not stop harness-client: {error}");
        }
    }
}

fn terminate(child: &mut Child) -> io::Result<()> {
    if let Err(error) = child.kill()
        && child.try_wait()?.is_none()
    {
        return Err(error);
    }
    child.wait()?;
    Ok(())
}

fn wait_for_listener(child: &mut Child, timeout: Duration) -> io::Result<String> {
    let stderr = child.stderr.take().expect("stderr is piped");
    let (sender, receiver) = mpsc::sync_channel(1);
    thread::Builder::new()
        .name("harness-client-stderr".into())
        .spawn(move || {
            let mut reader = BufReader::new(stderr);
            let result = read_listener(&mut reader);
            if sender.send(result).is_ok() {
                // Go writes diagnostics throughout its lifetime. Keep draining without exposing secrets.
                let _ = io::copy(&mut reader, &mut io::sink());
            }
        })?;
    let url = receiver
        .recv_timeout(timeout)
        .map_err(|cause| match cause {
            mpsc::RecvTimeoutError::Timeout => {
                io::Error::new(io::ErrorKind::TimedOut, "harness-client startup timed out")
            }
            mpsc::RecvTimeoutError::Disconnected => io::Error::other("lost harness-client stderr"),
        })??;
    if let Some(status) = child.try_wait()? {
        return Err(io::Error::other(format!(
            "harness-client exited ({status})"
        )));
    }
    Ok(url)
}

fn read_listener(reader: impl BufRead) -> io::Result<String> {
    // serve_tcp.go announces the OS-assigned port only after net.Listen succeeds.
    for line in reader.take(START_OUTPUT_LIMIT).lines() {
        let line = line?;
        if line.contains("not logged in; run `harness login") {
            return Err(io::Error::new(
                io::ErrorKind::PermissionDenied,
                "harness-client requires sign-in",
            ));
        }
        let Some(address) =
            line.strip_prefix("harness-client: serving AgentService on http://127.0.0.1:")
        else {
            continue;
        };
        if let Some((port, _)) = address.split_once(" (Connect ")
            && let Ok(port) = port.parse::<std::num::NonZeroU16>()
        {
            return Ok(format!("http://127.0.0.1:{port}"));
        }
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "invalid AgentService listener",
        ));
    }
    Err(io::Error::other(
        "harness-client did not announce a listener",
    ))
}

#[cfg(test)]
mod tests;
