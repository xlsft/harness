//! Tauri adapter for the shared desktop link queue.

use harness_links::DeepLink;
pub use harness_links::Links;
use tauri::{AppHandle, Emitter, Manager, State};

/// Notify the current window only after the shared queue has accepted the URLs.
pub fn receive(app: &AppHandle, urls: impl IntoIterator<Item = String>) {
    let delivery = app.state::<Links>().receive(urls, std::path::Path::is_dir);
    if delivery.queued {
        let _ = app.emit("deep-link", ());
    }
    if delivery.focus {
        if let Some(w) = app.get_webview_window("main") {
            let _ = w.show();
            let _ = w.unminimize();
            let _ = w.set_focus();
        }
    }
}

/// The links that came since the last call, oldest first.
#[tauri::command]
pub fn take_deep_links(links: State<'_, Links>) -> Vec<DeepLink> {
    links.take()
}
