//! One private 16 kHz mono WAV recording owned by one draft.

use std::{
    ffi::{CString, c_char, c_void},
    fs, io,
    os::unix::fs::PermissionsExt,
    ptr::NonNull,
};

use tempfile::TempDir;

unsafe extern "C" {
    fn harness_microphone_access(request: bool) -> i32;
    fn harness_microphone_begin(path: *const c_char, duration: f64) -> *mut c_void;
    fn harness_microphone_level(handle: *mut c_void) -> f32;
    fn harness_microphone_end(handle: *mut c_void);
}

const RECORDING_LIMIT: u64 = 25 << 20; // server/speech.go maxSpeechAudio
const PCM_BYTES_PER_SECOND: u64 = 16_000 * 2;
const RECORDING_NAME: &str = "message.wav";

/// A user-initiated recording. Dropping the owner discards the clip without transcribing it.
pub struct Microphone {
    directory: TempDir,
    handle: Option<NonNull<c_void>>,
}

fn authorized(request: bool) -> io::Result<bool> {
    // SAFETY: The native check takes no pointers and retains no Rust callbacks.
    match unsafe { harness_microphone_access(request) } {
        1 => Ok(true),
        0 => Ok(false),
        -2 => Err(io::ErrorKind::Unsupported.into()),
        _ => Err(io::ErrorKind::PermissionDenied.into()),
    }
}

impl Microphone {
    /// Ask the operating system for permission after the user presses the microphone.
    pub fn request() -> io::Result<Self> {
        authorized(true)?;
        Ok(Self {
            directory: tempfile::Builder::new()
                .permissions(fs::Permissions::from_mode(0o700))
                .tempdir()?,
            handle: None,
        })
    }

    /// Start only if this draft still owns the request. None means permission is pending.
    pub fn level(&mut self) -> io::Result<Option<f32>> {
        let handle = match self.handle {
            Some(handle) => handle,
            None => {
                if !authorized(false)? {
                    return Ok(None);
                }
                let path = self.directory.path().join(RECORDING_NAME);
                let name = CString::new(path.as_os_str().as_encoded_bytes())?;
                // Leave one second for the WAV header and encoder padding.
                let seconds = (RECORDING_LIMIT / PCM_BYTES_PER_SECOND - 1) as f64;
                // SAFETY: The URL constructor copies the terminated path before returning.
                let raw = unsafe { harness_microphone_begin(name.as_ptr(), seconds) };
                let handle = NonNull::new(raw).ok_or(io::ErrorKind::NotConnected)?;
                self.handle = Some(handle);
                handle
            }
        };
        // SAFETY: The retained recorder stays alive until stop takes its handle.
        let level = unsafe { harness_microphone_level(handle.as_ptr()) };
        if !level.is_finite() {
            return Err(io::ErrorKind::UnexpectedEof.into());
        }
        Ok(Some(level))
    }

    fn stop(&mut self) {
        if let Some(handle) = self.handle.take() {
            // SAFETY: The unique retained reference is transferred to ARC exactly once.
            unsafe { harness_microphone_end(handle.as_ptr()) };
        }
    }

    /// Finalize the clip and return its WAV data. The temporary directory is removed on drop.
    pub fn finish(mut self) -> io::Result<Vec<u8>> {
        self.stop();
        let path = self.directory.path().join(RECORDING_NAME);
        if fs::metadata(&path)?.len() > RECORDING_LIMIT {
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        fs::read(path)
    }
}

impl Drop for Microphone {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cancelling_a_pending_capture_discards_its_private_directory() {
        let capture = Microphone {
            directory: tempfile::tempdir().unwrap(),
            handle: None,
        };
        let path = capture.directory.path().to_path_buf();
        fs::write(path.join(RECORDING_NAME), b"unsubmitted").unwrap();
        drop(capture);
        assert!(!path.exists());
    }

    #[test]
    fn oversized_recordings_are_removed_without_reading_them_into_memory() {
        let capture = Microphone {
            directory: tempfile::tempdir().unwrap(),
            handle: None,
        };
        let path = capture.directory.path().join(RECORDING_NAME);
        fs::File::create(&path)
            .unwrap()
            .set_len(RECORDING_LIMIT + 1)
            .unwrap();
        assert_eq!(
            capture.finish().unwrap_err().kind(),
            io::ErrorKind::FileTooLarge
        );
        assert!(!path.exists());
    }
}
