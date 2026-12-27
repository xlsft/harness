use std::io;
use std::path::{Component, Path, PathBuf, Prefix};

/// Resolve a local Read target for the file manager after an explicit user action.
/// Run on a worker. Relative paths belong to the session, never the app's working directory.
pub fn resolve_reveal_path(cwd: &str, path: &str) -> io::Result<PathBuf> {
    let file = local_path(path)?;
    let full = if file.is_absolute() {
        file.to_owned()
    } else {
        let folder = local_path(cwd)?;
        if !folder.is_absolute() {
            return Err(io::Error::from(io::ErrorKind::InvalidInput));
        }
        folder.join(file)
    };
    if !full.metadata()?.is_file() {
        return Err(io::Error::from(io::ErrorKind::InvalidInput));
    }
    Ok(full)
}

fn local_path(value: &str) -> io::Result<&Path> {
    let path = Path::new(value);
    if value.trim().is_empty()
        || value.chars().any(char::is_control)
        || value.starts_with("//")
        || value.starts_with(r"\\")
        || value.contains("://")
        || path.components().any(|part| match part {
            Component::Prefix(prefix) => {
                !matches!(prefix.kind(), Prefix::Disk(_)) || !path.is_absolute()
            }
            Component::RootDir => !path.is_absolute(),
            Component::ParentDir => true,
            _ => false,
        })
    {
        return Err(io::Error::from(io::ErrorKind::InvalidInput));
    }
    Ok(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    const FOLDER: &str = env!("CARGO_MANIFEST_DIR");

    #[test]
    fn accepts_absolute_files_and_resolves_relative_paths_in_the_session() {
        let expected = Path::new(FOLDER).join("src/reveal.rs");
        assert_eq!(
            resolve_reveal_path(FOLDER, "src/reveal.rs").unwrap(),
            expected
        );
        assert_eq!(
            resolve_reveal_path("", expected.to_str().unwrap()).unwrap(),
            expected
        );
    }

    #[test]
    fn rejects_ambiguous_targets_before_consulting_the_filesystem() {
        for (cwd, path) in [
            ("", "Cargo.toml"),
            ("relative", "Cargo.toml"),
            (FOLDER, "src/../Cargo.toml"),
            (FOLDER, "file:///etc/passwd"),
            (FOLDER, "https://example.org/file"),
            (FOLDER, "//host/share/file"),
            (FOLDER, r"\\host\share\file"),
            (FOLDER, "Cargo.toml\n"),
            (FOLDER, ""),
        ] {
            assert_eq!(
                resolve_reveal_path(cwd, path).unwrap_err().kind(),
                io::ErrorKind::InvalidInput
            );
        }
    }

    #[test]
    fn rejects_missing_files_and_directories() {
        assert_eq!(
            resolve_reveal_path(FOLDER, "src").unwrap_err().kind(),
            io::ErrorKind::InvalidInput
        );
        assert_eq!(
            resolve_reveal_path(FOLDER, "missing-file")
                .unwrap_err()
                .kind(),
            io::ErrorKind::NotFound
        );
    }
}
