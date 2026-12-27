//! Profile-local storage for native settings, independent of the connected agent.

use std::{env, fs, io, path::PathBuf};

use serde::{Serialize, de::DeserializeOwned};
use tempfile::NamedTempFile;

/// One JSON document in the active Harness profile. Consumers own its schema.
pub struct Preferences(PathBuf);

impl Preferences {
    /// Window placement and preferred split sizes.
    pub fn layout() -> io::Result<Self> {
        Self::resolve("layout.json")
    }

    /// Last submitted sign-in endpoint, isolated alongside the sidecar profile.
    pub fn login_server(home: Option<&std::path::Path>) -> io::Result<Self> {
        Self::resolve_in(home, "login-server.json")
    }

    /// Recent identity metadata belongs to the same profile as the sign-in form.
    pub fn recent_accounts(home: Option<&std::path::Path>) -> io::Result<Self> {
        Self::resolve_in(home, "recent-accounts.json")
    }

    fn resolve_in(home: Option<&std::path::Path>, file: &str) -> io::Result<Self> {
        match home {
            Some(home) => Ok(Self(home.join("desktop").join(file))),
            None => Self::resolve(file),
        }
    }

    /// Local language selection, available before connecting.
    pub fn language() -> io::Result<Self> {
        Self::resolve("language.json")
    }

    /// Paired light and dark theme IDs, independent of the active connection.
    pub fn palette() -> io::Result<Self> {
        Self::resolve("palette.json")
    }

    /// Whether this profile reads new answers aloud.
    pub fn auto_read() -> io::Result<Self> {
        Self::resolve("read-aloud.json")
    }

    /// Ordered keys for model shortcuts.
    pub fn pinned_models() -> io::Result<Self> {
        Self::resolve("models.json")
    }

    /// Keys for the user's pinned sidebar groups.
    pub fn pinned_groups() -> io::Result<Self> {
        Self::resolve("groups.json")
    }

    /// Preferred history grouping, independent of the active connection.
    pub fn sidebar_grouping() -> io::Result<Self> {
        Self::resolve("sidebar-grouping.json")
    }

    /// Manual order of pinned and regular sidebar groups, scoped by account and view.
    pub fn sidebar_order() -> io::Result<Self> {
        Self::resolve("sidebar-order.json")
    }

    fn resolve(file: &str) -> io::Result<Self> {
        let home = env::var_os("HARNESS_HOME")
            .filter(|value| !value.is_empty())
            .map(PathBuf::from)
            .or_else(|| env::home_dir().map(|home| home.join(".harness")))
            .ok_or_else(|| io::Error::other("cannot locate the Harness profile"))?;
        Ok(Self(home.join("desktop").join(file)))
    }

    /// Read typed preferences. A new profile has no saved value.
    pub fn read<T: DeserializeOwned>(&self) -> io::Result<Option<T>> {
        let data = match fs::read(&self.0) {
            Ok(data) => data,
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(None),
            Err(error) => return Err(error),
        };
        Ok(Some(serde_json::from_slice(&data)?))
    }

    /// Replace a complete document atomically, keeping the last good copy if encoding fails.
    pub fn write<T: Serialize + ?Sized>(&self, value: &T) -> io::Result<()> {
        let directory = self.0.parent().expect("desktop settings directory");
        let mut builder = fs::DirBuilder::new();
        #[cfg(unix)]
        {
            use std::os::unix::fs::DirBuilderExt;
            builder.mode(0o700);
        }
        builder.recursive(true).create(directory)?;
        let mut file = NamedTempFile::new_in(directory)?;
        serde_json::to_writer(&mut file, value)?;
        file.persist(&self.0)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeMap;

    #[test]
    fn absent_settings_are_lazy_and_successive_writes_replace() {
        let home = tempfile::tempdir().unwrap();
        let settings = Preferences(home.path().join("desktop/layout.json"));
        assert_eq!(settings.read::<Vec<u32>>().unwrap(), None);
        assert!(!home.path().join("desktop").exists());
        settings.write(&[100, 200]).unwrap();
        settings.write(&[42]).unwrap();
        assert_eq!(settings.read::<Vec<u32>>().unwrap(), Some(vec![42]));
    }

    #[test]
    fn a_failed_write_keeps_the_last_good_document() {
        let home = tempfile::tempdir().unwrap();
        let settings = Preferences(home.path().join("layout.json"));
        settings.write("unchanged").unwrap();
        assert!(settings.write(&BTreeMap::from([((1, 2), 3)])).is_err());
        assert_eq!(
            settings.read::<String>().unwrap().as_deref(),
            Some("unchanged")
        );
        assert_eq!(fs::read_dir(home.path()).unwrap().count(), 1);
    }
}
