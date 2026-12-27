//! Restore the last mode and both local palette choices before connecting to a device.

use gpui::App;
use harness_platform::Preferences;
use harness_shell::Shell;
use serde::{Deserialize, Serialize};

#[derive(Default, Deserialize, Serialize)]
#[serde(default)]
pub(super) struct Palettes {
    mode: String,
    light: String,
    dark: String,
}

impl Palettes {
    /// Read before starting the event loop. Empty IDs defer to the palette registry.
    pub(super) fn load() -> Self {
        match Preferences::palette().and_then(|file| file.read()) {
            Ok(saved) => saved.unwrap_or_default(),
            Err(error) => {
                eprintln!("Could not restore theme choices: {error}");
                Self::default()
            }
        }
    }

    /// Apply both choices before any window can render and save each edit atomically.
    pub(super) fn install(self, cx: &mut App) {
        Shell::install_appearance(
            &self.mode,
            &self.light,
            &self.dark,
            |mode, light, dark| {
                Preferences::palette()?.write(&Self {
                    mode: mode.to_owned(),
                    light: light.to_owned(),
                    dark: dark.to_owned(),
                })
            },
            cx,
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::de::value::{Error, MapDeserializer};

    #[test]
    fn missing_choice_keeps_the_other_mode_and_defers_to_the_registry() {
        for (key, expected) in [("light", ("sample", "")), ("dark", ("", "sample"))] {
            let settings = MapDeserializer::<_, Error>::new([(key, "sample")].into_iter());
            let saved = Palettes::deserialize(settings).unwrap();
            assert!(saved.mode.is_empty());
            assert_eq!((saved.light.as_str(), saved.dark.as_str()), expected);
        }
    }
}
