//! Adapt the host recorder to the shell without making the view depend on the platform.

use harness_shell::Shell;

#[cfg(target_os = "macos")]
struct Capture(harness_platform::Microphone);

#[cfg(target_os = "macos")]
impl harness_shell::Recording for Capture {
    fn level(&mut self) -> std::io::Result<Option<f32>> {
        self.0.level()
    }

    fn finish(self: Box<Self>) -> std::io::Result<Vec<u8>> {
        self.0.finish()
    }
}

pub(super) fn install(shell: Shell) -> Shell {
    #[cfg(target_os = "macos")]
    let shell =
        shell.with_microphone(|| Ok(Box::new(Capture(harness_platform::Microphone::request()?))));
    shell
}
