//! Keep sidebar and composer pins separate from the remote account.

use std::io;

use gpui::{App, Context, WindowHandle};
use harness_platform::Preferences;
use harness_shell::Shell;
use serde::{Serialize, de::DeserializeOwned};

/// Restore local pins before rendering. Only save changed sets on release.
pub(super) fn install(window: WindowHandle<Shell>, cx: &mut App) {
    window
        .update(cx, |shell, _, cx| {
            bind(
                shell,
                cx,
                Preferences::pinned_models(),
                Shell::set_pinned_models,
                |shell| shell.pinned_models().to_vec(),
            );
            bind(
                shell,
                cx,
                Preferences::pinned_groups(),
                Shell::set_pinned_groups,
                |shell| shell.pinned_groups().clone(),
            );
            bind(
                shell,
                cx,
                Preferences::sidebar_grouping(),
                Shell::set_sidebar_grouping,
                Shell::sidebar_grouping,
            );
            bind(
                shell,
                cx,
                Preferences::sidebar_order(),
                Shell::set_sidebar_order,
                Shell::sidebar_order,
            );
        })
        .expect("main window is open");
}

fn bind<T: Default + Clone + PartialEq + Serialize + DeserializeOwned + 'static>(
    shell: &mut Shell,
    cx: &mut Context<Shell>,
    file: io::Result<Preferences>,
    restore: fn(&mut Shell, T),
    snapshot: fn(&Shell) -> T,
) {
    let Ok(file) = file else { return };
    let previous = match file.read::<T>() {
        Ok(saved) => saved.unwrap_or_default(),
        Err(error) => {
            eprintln!("Could not restore pins: {error}");
            T::default()
        }
    };
    restore(shell, previous.clone());
    cx.on_release(move |shell, _| {
        let current = snapshot(shell);
        if current != previous
            && let Err(error) = file.write(&current)
        {
            eprintln!("Could not save pins: {error}");
        }
    })
    .detach();
}
