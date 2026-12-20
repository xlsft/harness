//! harness desktop shell: the shared web UI (packages/legacy/web) in a native window, talking to a
//! `harness-client` sidecar on this machine.
//!
//! The shell owns the sidecar. It asks it whether the user is signed in (`whoami --json`), runs the
//! device-flow sign-in (`login --json`, events forwarded to the UI as `login-event`), and once signed in
//! starts `serve --listen` on a free loopback port with a random bearer token. The UI gets the endpoint
//! from `agent_endpoint` and talks Connect to it, like the web UI does with a manually started client.

use std::io::{BufRead, BufReader};
use std::net::{SocketAddr, TcpListener, TcpStream};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
use tauri_plugin_opener::OpenerExt;

mod deeplink;
mod folder;
#[cfg(target_os = "macos")]
mod permissions;
mod update;

/// Origins the webview loads the UI from (macOS/Linux, Windows, dev server); the sidecar allows them.
const ORIGINS: &str = "tauri://localhost,http://tauri.localhost,http://localhost:3210";

#[derive(Default)]
struct Shell {
    serve: Mutex<Option<Serve>>,
    login: Mutex<Option<Child>>,
    /// Set once the UI agreed to quit (nothing running, or the user confirmed): the next exit goes through.
    quit_confirmed: std::sync::atomic::AtomicBool,
    /// When the last quit request went to the UI (ms since the epoch): a second one within QUIT_AGAIN_MS quits
    /// anyway, so a hung or unloaded UI never keeps the app open.
    quit_asked_at: std::sync::atomic::AtomicU64,
    /// The update the last check found, until it is installed.
    update: Mutex<Option<tauri_plugin_updater::Update>>,
}

const QUIT_AGAIN_MS: u64 = 3000;

struct Serve {
    child: Child,
    endpoint: Endpoint,
}

#[derive(Clone, Serialize)]
struct Endpoint {
    url: String,
    token: String,
}

/// The sidecar binary: Tauri places external binaries next to the app executable.
fn sidecar() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let name = if cfg!(windows) { "harness-client.exe" } else { "harness-client" };
    let path = exe.parent().ok_or("no executable directory")?.join(name);
    if path.exists() {
        Ok(path)
    } else {
        Err(format!("harness-client not found at {}", path.display()))
    }
}

fn random_token() -> Result<String, String> {
    let mut buf = [0u8; 32];
    getrandom::getrandom(&mut buf).map_err(|e| e.to_string())?;
    Ok(buf.iter().map(|b| format!("{b:02x}")).collect())
}

fn free_port() -> Result<u16, String> {
    let l = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
    Ok(l.local_addr().map_err(|e| e.to_string())?.port())
}

/// Signed-in state from `harness-client whoami --json`: {signed_in, email, server, ...}.
#[tauri::command]
fn auth_status(app: AppHandle) -> Result<Value, String> {
    let out = Command::new(sidecar()?)
        .env("HARNESS_DESKTOP_VERSION", app.package_info().version.to_string())
        .args(["whoami", "--json"])
        .output()
        .map_err(|e| e.to_string())?;
    let line = String::from_utf8_lossy(&out.stdout);
    serde_json::from_str(line.trim()).map_err(|e| format!("whoami: {e}: {line}"))
}

/// What the machine's administrator configured for this installation, from `harness-client config machine --json`: the
/// sidecar is the one reader of the profile, the registry and the policy files (deploy/mdm). Nothing configured, or a
/// sidecar that can't say, is the default: the user picks the server, and updates come from GitHub.
#[derive(Clone, Default, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Machine {
    #[serde(default)]
    server_url: String,
    #[serde(default)]
    disable_updates: bool,
    #[serde(default)]
    update_mirror_url: String,
}

pub(crate) fn machine() -> Machine {
    let Ok(path) = sidecar() else { return Machine::default() };
    let Ok(out) = Command::new(path).args(["config", "machine", "--json"]).output() else { return Machine::default() };
    serde_json::from_slice(&out.stdout).unwrap_or_default()
}

/// For the sign-in screen: a server set by the administrator is the only one offered.
#[tauri::command]
fn machine_config() -> Machine {
    machine()
}

// Carry presentation tokens only to the selected Harness server, never an identity provider.
fn verification_url(uri: &str, server: &str, theme: Option<&str>) -> String {
    let (Ok(mut url), Ok(base), Some(theme)) = (tauri::Url::parse(uri), tauri::Url::parse(server), theme) else {
        return uri.to_owned();
    };
    if url.origin() != base.origin() || !url.path().ends_with("/device") || url.fragment().is_some()
        || theme.is_empty() || theme.len() > 2048 {
        return uri.to_owned();
    }
    url.set_fragment(Some(&format!("harness-theme={theme}")));
    url.to_string()
}

#[test]
fn verification_theme_stays_on_the_device_page() {
    let base = "https://example.org";
    let theme = Some("scheme=dark&accent=%23ffff00");
    assert_eq!(verification_url("https://example.org/device?code=abc", base, theme),
        "https://example.org/device?code=abc#harness-theme=scheme=dark&accent=%23ffff00");
    for url in ["https://other.org/device", "https://example.org/oauth", "https://example.org/device#existing"] {
        assert_eq!(verification_url(url, base, theme), url);
    }
}

/// Starts the device-flow sign-in. Each JSON line of `login --json` is emitted as `login-event`
/// ({event: code | signed_in | error, ...}); the verification page opens in the default browser.
/// A login process that ends without a terminal event (a crash, a refusal on stderr) still gets one,
/// so the UI never waits on a spinner forever.
#[tauri::command]
fn login(app: AppHandle, shell: State<'_, Shell>, server: String, theme: Option<String>) -> Result<(), String> {
    if let Some(mut old) = shell.login.lock().unwrap().take() {
        let _ = old.kill();
    }
    let mut child = Command::new(sidecar()?)
        .env("HARNESS_DESKTOP_VERSION", app.package_info().version.to_string())
        .args(["login", "--json", server.trim()])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    let stdout = child.stdout.take().ok_or("no stdout")?;
    let mut stderr = child.stderr.take().ok_or("no stderr")?;
    let pid = child.id();
    *shell.login.lock().unwrap() = Some(child);
    // stderr is drained as it comes: a full pipe would otherwise block the login process.
    let errbuf = std::sync::Arc::new(std::sync::Mutex::new(String::new()));
    let errout = errbuf.clone();
    let drain = std::thread::spawn(move || {
        use std::io::Read;
        let mut s = String::new();
        let _ = stderr.read_to_string(&mut s);
        *errout.lock().unwrap() = s;
    });
    std::thread::spawn(move || {
        let mut terminal = false;
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            let Ok(mut ev) = serde_json::from_str::<Value>(&line) else { continue };
            if ev["event"] == "code" {
                if let Some(uri) = ev["verification_uri"].as_str() {
                    let target = verification_url(uri, &server, theme.as_deref());
                    let _ = app.opener().open_url(&target, None::<&str>);
                    ev["verification_uri"] = Value::String(target);
                }
            }
            if ev["event"] == "signed_in" || ev["event"] == "error" {
                terminal = true;
            }
            let _ = app.emit("login-event", ev);
        }
        let _ = drain.join();
        // Cancelled or replaced by a newer login: stay quiet.
        let current = app.state::<Shell>().login.lock().unwrap().as_ref().map(|c| c.id());
        if terminal || current != Some(pid) {
            return;
        }
        let tail = errbuf.lock().unwrap().trim().chars().take(300).collect::<String>();
        let message = if tail.is_empty() { "the login process ended without an answer".to_string() } else { format!("login failed: {tail}") };
        let _ = app.emit("login-event", serde_json::json!({ "event": "error", "message": message }));
    });
    Ok(())
}

#[tauri::command]
fn cancel_login(shell: State<'_, Shell>) {
    if let Some(mut child) = shell.login.lock().unwrap().take() {
        let _ = child.kill();
    }
}

/// Signs out: stops the agent and forgets the credentials.
#[tauri::command]
fn logout(shell: State<'_, Shell>) -> Result<(), String> {
    stop_serve(&shell);
    let status = Command::new(sidecar()?).arg("logout").status().map_err(|e| e.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("harness-client logout failed".into())
    }
}

/// Quitting (⌘Q, the menu, or closing the window) first asks the UI, which warns when sessions, background
/// tasks or agents are still running; it calls this to really quit.
#[tauri::command]
fn confirm_quit(app: AppHandle, shell: State<'_, Shell>) {
    shell.quit_confirmed.store(true, std::sync::atomic::Ordering::SeqCst);
    app.exit(0);
}

/// Hands a quit request to the UI unless it was already confirmed; true when the request was held back.
fn hold_quit(app: &AppHandle) -> bool {
    let shell = app.state::<Shell>();
    if shell.quit_confirmed.load(std::sync::atomic::Ordering::SeqCst) {
        return false;
    }
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let last = shell.quit_asked_at.swap(now, std::sync::atomic::Ordering::SeqCst);
    if now.saturating_sub(last) < QUIT_AGAIN_MS {
        return false;
    }
    let _ = app.emit("quit-requested", ());
    true
}

/// The local AgentService endpoint, starting `harness-client serve` on first use (or after it exited).
#[tauri::command]
fn agent_endpoint(shell: State<'_, Shell>) -> Result<Endpoint, String> {
    let mut serve = shell.serve.lock().unwrap();
    if let Some(s) = serve.as_mut() {
        if matches!(s.child.try_wait(), Ok(None)) {
            return Ok(s.endpoint.clone());
        }
    }
    let port = free_port()?;
    let token = random_token()?;
    let addr = format!("127.0.0.1:{port}");
    let out = sidecar_output().ok();
    let child = Command::new(sidecar()?)
        .args(["serve", "--listen", &addr])
        .env("HARNESS_AGENT_TOKEN", &token)
        .env("HARNESS_AGENT_CORS_ORIGINS", ORIGINS)
        // Exit when this app goes away without stopping it (crash, dev rebuild).
        .env("HARNESS_EXIT_WITH_PARENT", "1")
        .stdin(Stdio::null())
        // Nobody reads an app's stdout and stderr: they go to the client's log folder, where its own log is.
        .stdout(out.as_ref().and_then(|f| f.try_clone().ok()).map(Stdio::from).unwrap_or_else(Stdio::null))
        .stderr(out.map(Stdio::from).unwrap_or_else(Stdio::null))
        .spawn()
        .map_err(|e| e.to_string())?;
    let endpoint = Endpoint { url: format!("http://{addr}"), token };
    let mut s = Serve { child, endpoint: endpoint.clone() };
    wait_listening(&mut s.child, &addr)?;
    *serve = Some(s);
    Ok(endpoint)
}

/// Match config.Home in packages/client.
fn client_home() -> Option<PathBuf> {
    let home = match std::env::var_os("HARNESS_HOME") {
        Some(h) if !h.is_empty() => PathBuf::from(h),
        _ => {
            let user = std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" })?;
            PathBuf::from(user).join(".harness")
        }
    };
    Some(home)
}

/// Size at which sidecar.log moves to sidecar.log.1 when the sidecar starts; SIDECAR_LOG_KEEP older files stay.
const SIDECAR_LOG_MAX: u64 = 2 << 20;
const SIDECAR_LOG_KEEP: u32 = 3;

/// The sidecar's stdout and stderr (startup errors, panics; its log lines go to client.log beside it): appended to
/// sidecar.log, which rotates when the sidecar starts once it has grown past SIDECAR_LOG_MAX.
fn sidecar_output() -> std::io::Result<std::fs::File> {
    let home = client_home().ok_or_else(|| std::io::Error::other("no home folder"))?;
    let dir = home.join("logs");
    std::fs::create_dir_all(&dir)?;
    let path = dir.join("sidecar.log");
    rotate_log(&path, SIDECAR_LOG_MAX, SIDECAR_LOG_KEEP);
    let mut opts = std::fs::OpenOptions::new();
    opts.create(true).append(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        opts.mode(0o600);
    }
    opts.open(path)
}

/// Moves path to path.1 (and .1 to .2, ...) once it is larger than max, keeping keep older files.
fn rotate_log(path: &std::path::Path, max: u64, keep: u32) {
    let big = std::fs::metadata(path).map(|m| m.len() > max).unwrap_or(false);
    if !big {
        return;
    }
    let name = |i: u32| PathBuf::from(format!("{}.{i}", path.display()));
    let _ = std::fs::remove_file(name(keep));
    for i in (1..keep).rev() {
        let _ = std::fs::rename(name(i), name(i + 1));
    }
    let _ = std::fs::rename(path, name(1));
}

#[cfg(test)]
mod log_tests {
    use super::rotate_log;

    #[test]
    fn rotates_past_the_cap_and_keeps_a_few() {
        let dir = std::env::temp_dir().join(format!("harness-sidecar-log-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("sidecar.log");
        for i in 0..5 {
            std::fs::write(&path, format!("run {i} {}", "x".repeat(20))).unwrap();
            rotate_log(&path, 10, 2);
        }
        assert!(!path.exists(), "rotated away");
        assert!(std::fs::read_to_string(dir.join("sidecar.log.1")).unwrap().starts_with("run 4"));
        assert!(std::fs::read_to_string(dir.join("sidecar.log.2")).unwrap().starts_with("run 3"));
        assert!(!dir.join("sidecar.log.3").exists());
        std::fs::write(&path, "small").unwrap();
        rotate_log(&path, 10, 2);
        assert!(path.exists(), "a small log stays");
        let _ = std::fs::remove_dir_all(&dir);
    }
}

/// Waits until the sidecar accepts connections (or exits, e.g. when not signed in).
fn wait_listening(child: &mut Child, addr: &str) -> Result<(), String> {
    let sa: SocketAddr = addr.parse().map_err(|e: std::net::AddrParseError| e.to_string())?;
    let deadline = Instant::now() + Duration::from_secs(15);
    while Instant::now() < deadline {
        if let Ok(Some(status)) = child.try_wait() {
            return Err(format!("harness-client serve exited ({status})"));
        }
        if TcpStream::connect_timeout(&sa, Duration::from_millis(200)).is_ok() {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = child.kill();
    Err("harness-client serve did not start in time".into())
}

fn stop_serve(shell: &Shell) {
    if let Some(mut s) = shell.serve.lock().unwrap().take() {
        let _ = s.child.kill();
        let _ = s.child.wait();
    }
}

/// The window background behind the web page (seen before the UI paints and while resizing): the ground colour
/// of the theme in use, which the UI reports (set_ground) and which is kept for the next start; until then the
/// default theme of the system's kind (app/themes in the ui package).
fn ground(theme: tauri::Theme) -> tauri::window::Color {
    match theme {
        tauri::Theme::Light => tauri::window::Color(0xff, 0xff, 0xff, 0xff),
        _ => tauri::window::Color(0, 0, 0, 0xff),
    }
}

fn ground_file(app: &AppHandle) -> Option<std::path::PathBuf> {
    app.path().app_config_dir().ok().map(|d| d.join("ground"))
}

fn parse_hex(s: &str) -> Option<tauri::window::Color> {
    let h = s.trim().trim_start_matches('#');
    if h.len() != 6 {
        return None;
    }
    let v = u32::from_str_radix(h, 16).ok()?;
    Some(tauri::window::Color((v >> 16) as u8, (v >> 8) as u8, v as u8, 0xff))
}

/// The UI's theme ground colour (#rrggbb): the window background now and at the next start.
#[tauri::command]
fn set_ground(app: AppHandle, color: String) -> Result<(), String> {
    let c = parse_hex(&color).ok_or("expected #rrggbb")?;
    for w in app.webview_windows().values() {
        let _ = w.set_background_color(Some(c));
    }
    if let Some(f) = ground_file(&app) {
        if let Some(dir) = f.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        let _ = std::fs::write(f, color.trim());
    }
    Ok(())
}

/// Writes a download's bytes to the path the user picked in the native save dialog (the UI asks first;
/// cancelling the dialog never reaches this).
#[tauri::command]
fn save_file(path: String, bytes: Vec<u8>) -> Result<(), String> {
    std::fs::write(&path, &bytes).map_err(|e| format!("{path}: {e}"))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            tauri::plugin::Builder::<_>::new("context-menu")
                .js_init_script_on_all_frames(include_str!("context.js"))
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_deep_link::init())
        .manage(Shell::default())
        .manage(deeplink::Links::default())
        .setup(|app| {
            let saved = ground_file(app.handle()).and_then(|f| std::fs::read_to_string(f).ok()).and_then(|s| parse_hex(&s));
            #[cfg(target_os = "macos")]
            if !cfg!(debug_assertions) {
                let handle = app.handle().clone();
                let previous_install = saved.is_some();
                tauri::async_runtime::spawn_blocking(move || {
                    if let Err(e) = permissions::on_launch(&handle, previous_install) {
                        eprintln!("Could not restore Computer Use permissions: {e}");
                    }
                });
            }
            // harness:// links (deeplink.rs): the one the app was started with, and those that come while it runs.
            use tauri_plugin_deep_link::DeepLinkExt;
            let handle = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                deeplink::receive(&handle, event.urls().into_iter().map(|u| u.to_string()));
            });
            if let Ok(Some(urls)) = app.deep_link().get_current() {
                deeplink::receive(app.handle(), urls.into_iter().map(|u| u.to_string()));
            }
            for w in app.webview_windows().values() {
                if let Some(c) = saved {
                    let _ = w.set_background_color(Some(c));
                } else if let Ok(theme) = w.theme() {
                    let _ = w.set_background_color(Some(ground(theme)));
                }
            }
            Ok(())
        })
        .on_window_event(|window, event| match event {
            // The UI reports the new theme's ground (set_ground); this is only the fallback before it has.
            tauri::WindowEvent::ThemeChanged(theme) => {
                if ground_file(window.app_handle()).map(|f| !f.exists()).unwrap_or(true) {
                    let _ = window.set_background_color(Some(ground(*theme)));
                }
            }
            tauri::WindowEvent::CloseRequested { api, .. } => {
                if hold_quit(window.app_handle()) {
                    api.prevent_close();
                }
            }
            _ => {}
        })
        .invoke_handler(tauri::generate_handler![
            auth_status,
            machine_config,
            login,
            cancel_login,
            logout,
            agent_endpoint,
            confirm_quit,
            set_ground,
            save_file,
            folder::folder_targets,
            folder::open_folder,
            deeplink::take_deep_links,
            update::update_check,
            update::update_install,
            update::update_restart
        ])
        .build(tauri::generate_context!())
        .expect("error while building the harness desktop app")
        .run(|app, event| {
            // ⌘Q / Quit from the menu (code None: not app.exit) goes through the UI first.
            if let RunEvent::ExitRequested { code: None, api, .. } = &event {
                if hold_quit(app) {
                    api.prevent_exit();
                }
            }
            if let RunEvent::Exit = event {
                let shell = app.state::<Shell>();
                stop_serve(&shell);
                let login = shell.login.lock().unwrap().take();
                if let Some(mut child) = login {
                    let _ = child.kill();
                }
            }
        });
}
