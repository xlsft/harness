//! Bind the platform player to the shell's shared speech channel.

#[cfg(target_os = "macos")]
struct Player(harness_platform::Playback);

#[cfg(target_os = "macos")]
impl harness_shell::playback::Output for Player {
    fn active(&self) -> bool {
        self.0.active()
    }
}

pub(super) fn install(_cx: &mut gpui::App) {
    #[cfg(target_os = "macos")]
    {
        use harness_shell::playback::{self, Source};
        playback::install(
            |source| {
                let player = match source {
                    Source::Audio(bytes) => harness_platform::Playback::audio(&bytes)?,
                    Source::System(text) => harness_platform::Playback::speak(&text)?,
                };
                Ok(Box::new(Player(player)))
            },
            _cx,
        );
    }
}
