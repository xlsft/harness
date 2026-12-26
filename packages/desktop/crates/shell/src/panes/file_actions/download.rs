//! Save an explicitly requested download after the user chooses its destination.
use gpui::App;
use harness_locales::tt;
use std::{fs::File, io::Write, path::Path};

pub(in crate::panes) fn download<T: Default + 'static>(
    cx: &App,
    name: &str,
    fetch: impl Future<Output = Result<(Vec<u8>, T), String>> + 'static,
) -> impl Future<Output = Result<T, String>> + 'static {
    let dialog = cx.prompt_for_new_path(Path::new(""), Some(name));
    let executor = cx.background_executor().clone();
    async move {
        let failure = || tt("files.save.failed").to_owned();
        let Some(path) = dialog
            .await
            .map_err(|_| failure())?
            .map_err(|_| failure())?
        else {
            return Ok(T::default());
        };
        let (bytes, result) = fetch.await?;
        executor
            .spawn(async move { save(&path, &bytes) })
            .await
            .map_err(|_| failure())?;
        Ok(result)
    }
}

fn save(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    // Never follow a symlink or replace a file that appeared while the dialog was open.
    let mut file = File::create_new(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;
    #[test]
    fn saving_an_existing_file_is_refused_without_changing_it() {
        let path = std::env::temp_dir().join(Uuid::new_v4().to_string());
        save(&path, b"original").unwrap();
        assert!(save(&path, b"replacement").is_err());
        assert_eq!(std::fs::read(&path).unwrap(), b"original");
        std::fs::remove_file(&path).unwrap();
    }
}
