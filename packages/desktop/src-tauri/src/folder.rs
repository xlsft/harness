//! Open a local session directory with an installed application. Neither the
//! program nor its arguments are supplied by the webview.
use std::path::PathBuf;
use std::process::Command;

#[cfg(target_os = "macos")]
fn applications() -> Vec<(&'static str, PathBuf)> {
    let mut roots = vec![
        PathBuf::from("/Applications"),
        PathBuf::from("/System/Applications/Utilities"),
    ];
    if let Some(home) = std::env::var_os("HOME") {
        roots.push(PathBuf::from(home).join("Applications"));
    }
    [
        ("VS Code", "Visual Studio Code.app"),
        ("Cursor", "Cursor.app"),
        ("Zed", "Zed.app"),
        ("Terminal", "Terminal.app"),
        ("iTerm", "iTerm.app"),
        ("Ghostty", "Ghostty.app"),
    ]
    .into_iter()
    .filter_map(|(name, app)| {
        let path = roots
            .iter()
            .map(|root| root.join(app))
            .find(|p| p.is_dir())?;
        Some((name, path))
    })
    .collect()
}

#[cfg(target_os = "windows")]
fn applications() -> Vec<(&'static str, PathBuf)> {
    let mut apps = Vec::new();
    for (name, key, relative) in [
        (
            "VS Code",
            "LOCALAPPDATA",
            r"Programs\Microsoft VS Code\Code.exe",
        ),
        ("VS Code", "ProgramFiles", r"Microsoft VS Code\Code.exe"),
        ("Cursor", "LOCALAPPDATA", r"Programs\cursor\Cursor.exe"),
        ("Terminal", "LOCALAPPDATA", r"Microsoft\WindowsApps\wt.exe"),
    ] {
        if let Some(root) = std::env::var_os(key) {
            let path = PathBuf::from(root).join(relative);
            if path.is_file() && !apps.iter().any(|(label, _)| *label == name) {
                apps.push((name, path));
            }
        }
    }
    apps
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
fn applications() -> Vec<(&'static str, PathBuf)> {
    [
        ("VS Code", "code"),
        ("Cursor", "cursor"),
        ("Zed", "zed"),
        ("Terminal", "x-terminal-emulator"),
    ]
    .into_iter()
    .filter_map(|(name, bin)| {
        let path = ["/usr/bin", "/usr/local/bin", "/snap/bin"]
            .iter()
            .map(|root| PathBuf::from(root).join(bin))
            .find(|p| p.is_file())?;
        Some((name, path))
    })
    .collect()
}

#[tauri::command]
pub fn folder_targets() -> Vec<&'static str> {
    applications().into_iter().map(|(label, _)| label).collect()
}

#[tauri::command]
pub async fn open_folder(target: String, path: PathBuf) -> Result<(), String> {
    if !path.is_absolute() || !path.is_dir() {
        return Err("Expected a local directory".into());
    }
    let (_, app) = applications()
        .into_iter()
        .find(|(name, _)| *name == target)
        .ok_or("Application unavailable")?;
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("/usr/bin/open");
        command.arg("-a").arg(app).arg(path);
        command
    };
    #[cfg(not(target_os = "macos"))]
    let mut command = {
        let mut command = Command::new(app);
        if target == "Terminal" {
            #[cfg(target_os = "windows")]
            command.arg("-d").arg(&path);
            command.current_dir(path);
        } else {
            command.arg(path);
        }
        command
    };
    let mut child = command.spawn().map_err(|e| e.to_string())?;
    std::thread::spawn(move || child.wait());
    Ok(())
}
