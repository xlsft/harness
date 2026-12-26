//! Device-local opt-in for reading new answers in the selected transcript.

use std::io;

use gpui::{App, Global};

/// A profile preference shared by speech settings and the active transcript.
pub struct AutoRead {
    enabled: bool,
    write: fn(bool) -> io::Result<()>,
}

impl Global for AutoRead {}

impl AutoRead {
    /// Register the native profile adapter once at application startup.
    pub fn install(enabled: bool, write: fn(bool) -> io::Result<()>, cx: &mut App) {
        cx.set_global(Self { enabled, write });
    }
}

pub(crate) fn automatic(cx: &App) -> bool {
    cx.try_global::<AutoRead>().is_some_and(|pref| pref.enabled)
}

pub(crate) fn set_automatic(enabled: bool, cx: &mut App) -> io::Result<()> {
    if enabled == automatic(cx) {
        return Ok(());
    }
    let write = cx
        .try_global::<AutoRead>()
        .ok_or(io::ErrorKind::Unsupported)?
        .write;
    write(enabled)?;
    AutoRead::install(enabled, write, cx);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[gpui::test]
    fn opt_in_is_local_and_requires_successful_storage(cx: &mut gpui::TestAppContext) {
        cx.update(|cx| {
            assert!(!automatic(cx));
            AutoRead::install(false, |_| Err(io::ErrorKind::PermissionDenied.into()), cx);
            assert!(set_automatic(true, cx).is_err());
            assert!(!automatic(cx));
            AutoRead::install(false, |_| Ok(()), cx);
            set_automatic(true, cx).unwrap();
            assert!(automatic(cx));
            set_automatic(false, cx).unwrap();
            assert!(!automatic(cx));
        });
    }
}
