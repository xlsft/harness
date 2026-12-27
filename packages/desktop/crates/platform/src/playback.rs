//! In-memory audio output. Dropping the owner stops playback immediately.

use std::{ffi::c_void, io, ptr::NonNull};

unsafe extern "C" {
    fn harness_playback_audio(bytes: *const u8, length: usize) -> *mut c_void;
    fn harness_playback_speak(bytes: *const u8, length: usize, russian: bool) -> *mut c_void;
    fn harness_playback_active(handle: *mut c_void) -> bool;
    fn harness_playback_stop(handle: *mut c_void);
}

/// A single audio player or system voice, confined to its creating thread.
pub struct Playback(NonNull<c_void>);

impl Playback {
    /// Play one complete file using the device's current audio output.
    pub fn audio(bytes: &[u8]) -> io::Result<Self> {
        if bytes.is_empty() {
            return Err(io::ErrorKind::InvalidData.into());
        }
        // SAFETY: NSData copies the borrowed bytes before returning.
        let handle = unsafe { harness_playback_audio(bytes.as_ptr(), bytes.len()) };
        NonNull::new(handle)
            .map(Self)
            .ok_or(io::ErrorKind::InvalidData.into())
    }

    /// Use the system voice when the user has not chosen a speech provider.
    pub fn speak(text: &str) -> io::Result<Self> {
        if text.trim().is_empty() {
            return Err(io::ErrorKind::InvalidInput.into());
        }
        // SAFETY: NSString copies the borrowed UTF-8 text before returning.
        let handle = unsafe { harness_playback_speak(text.as_ptr(), text.len(), russian(text)) };
        NonNull::new(handle)
            .map(Self)
            .ok_or(io::ErrorKind::Unsupported.into())
    }

    /// Whether the player or synthesizer is still speaking.
    pub fn active(&self) -> bool {
        // SAFETY: Self owns the retained player until Drop.
        unsafe { harness_playback_active(self.0.as_ptr()) }
    }
}

impl Drop for Playback {
    fn drop(&mut self) {
        // SAFETY: This is the only path that transfers ownership back to ARC.
        unsafe { harness_playback_stop(self.0.as_ptr()) }
    }
}

fn russian(text: &str) -> bool {
    text.chars()
        .filter(|c| ('\u{400}'..='\u{4ff}').contains(c))
        .count()
        > text.chars().filter(char::is_ascii_alphabetic).count()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_input_is_rejected_before_touching_audio() {
        assert!(Playback::audio(&[]).is_err());
        assert!(Playback::speak("  ").is_err());
    }

    #[test]
    fn system_voice_prefers_russian_only_for_predominantly_cyrillic_text() {
        assert!(russian("Проверим API"));
        assert!(!russian("Test под"));
        assert!(!russian("123"));
    }
}
