//! Share a single pending confirmation between native close and application shortcuts.

use std::{cell::Cell, rc::Rc};

use gpui::{App, KeyBinding, PromptButton, PromptLevel, Window, WindowHandle, actions};
use harness_locales::tt;
use harness_shell::Shell;

actions!(harness, [CloseWindow, Quit]);

/// Route close requests through the main window so the last-window handler can stop the worker.
pub(super) fn install(handle: WindowHandle<Shell>, cx: &mut App) {
    let pending = Rc::new(Cell::new(false));
    let native = pending.clone();
    handle
        .update(cx, move |_, window, cx| {
            window.on_window_should_close(cx, move |window, cx| {
                let active = window
                    .root::<Shell>()
                    .flatten()
                    .is_some_and(|shell| shell.read(cx).has_active_work());
                allow_close(&native, active, window, cx)
            });
        })
        .expect("main window is open");

    let close = move |cx: &mut App| {
        let pending = pending.clone();
        // Key dispatch still borrows the window. Re-enter after its current update.
        cx.defer(move |cx| {
            let _ = handle.update(cx, |shell, window, cx| {
                if allow_close(&pending, shell.has_active_work(), window, cx) {
                    window.remove_window();
                }
            });
        });
    };
    let quit = close.clone();
    cx.on_action(move |_: &CloseWindow, cx| close(cx));
    cx.on_action(move |_: &Quit, cx| quit(cx));
    let modifier = if cfg!(target_os = "macos") {
        "cmd"
    } else {
        "ctrl"
    };
    cx.bind_keys([
        KeyBinding::new(&format!("{modifier}-q"), Quit, None),
        KeyBinding::new(&format!("{modifier}-w"), CloseWindow, None),
    ]);
}

fn allow_close(pending: &Rc<Cell<bool>>, active: bool, window: &mut Window, cx: &mut App) -> bool {
    match request(pending, active) {
        Decision::Close => return true,
        Decision::Wait => return false,
        Decision::Ask => {}
    }
    let pending = pending.clone();
    let answer = window.prompt(
        PromptLevel::Warning,
        tt("app.quit.confirm"),
        Some(tt("app.quit.activeWarning")),
        &[
            PromptButton::cancel(tt("common.action.cancel")),
            PromptButton::new(tt("common.action.quit")),
        ],
        cx,
    );
    window
        .spawn(cx, async move |cx| {
            if confirm(&pending, answer.await.ok()) {
                let _ = cx.update(|window, _| window.remove_window());
            }
        })
        .detach();
    false
}

#[derive(Debug, PartialEq)]
enum Decision {
    Close,
    Wait,
    Ask,
}

fn request(pending: &Cell<bool>, active: bool) -> Decision {
    if pending.get() {
        return Decision::Wait;
    }
    if !active {
        return Decision::Close;
    }
    pending.set(true);
    Decision::Ask
}

fn confirm(pending: &Cell<bool>, answer: Option<usize>) -> bool {
    pending.replace(false) && answer == Some(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repeated_close_during_a_prompt_never_bypasses_confirmation() {
        let pending = Cell::new(false);
        assert_eq!(request(&pending, false), Decision::Close);
        assert_eq!(request(&pending, true), Decision::Ask);
        assert_eq!(request(&pending, true), Decision::Wait);
        assert_eq!(request(&pending, false), Decision::Wait);
        assert!(!confirm(&pending, Some(0)));
        assert_eq!(request(&pending, false), Decision::Close);
    }

    #[test]
    fn only_an_explicit_quit_in_an_open_prompt_can_close() {
        let pending = Cell::new(false);
        for answer in [None, Some(0), Some(2)] {
            assert_eq!(request(&pending, true), Decision::Ask);
            assert!(!confirm(&pending, answer));
        }
        assert_eq!(request(&pending, true), Decision::Ask);
        assert!(confirm(&pending, Some(1)));
        assert!(!confirm(&pending, Some(1)));
    }
}
