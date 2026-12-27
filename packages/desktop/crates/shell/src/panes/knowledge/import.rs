//! UTF-8 text import is limited to files selected in the native open dialog.
use super::{Knowledge, draft::MAX_CONTENT_BYTES};
use gpui::{Context, PathPromptOptions, Window};
use harness_locales::{format_tt, tt};
use std::{fs::File, io::Read, path::Path};

pub(super) struct Imported {
    name: String,
    text: String,
}

fn read(path: &Path) -> Result<Imported, String> {
    let failure = || tt("knowledge.failure").to_owned();
    let name = path
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(failure)?
        .to_owned();
    let file = File::open(path).map_err(|_| failure())?;
    if !file.metadata().map_err(|_| failure())?.is_file() {
        return Err(failure());
    }
    let mut bytes = Vec::new();
    file.take(MAX_CONTENT_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(|_| failure())?;
    decode(name, bytes)
}

fn decode(name: String, bytes: Vec<u8>) -> Result<Imported, String> {
    if bytes.len() > MAX_CONTENT_BYTES {
        return Err(tt("knowledge.tooLarge").to_owned());
    }
    let text = String::from_utf8(bytes).map_err(|_| format_tt("knowledge.notText", &[&name]))?;
    Ok(Imported {
        name,
        text: text.trim_start_matches('\u{feff}').to_owned(),
    })
}

impl Knowledge {
    pub(super) fn import(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        if self.editor.busy()
            || !self
                .editor
                .active
                .as_ref()
                .is_some_and(|draft| draft.original.is_none())
        {
            return;
        }
        let picker = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: false,
            prompt: Some(tt("knowledge.loadFile").into()),
        });
        let executor = cx.background_executor().clone();
        let handle = window.window_handle();
        self.editor.file.load_then(
            cx,
            |this| &mut this.editor.file,
            async move {
                let failure = || tt("knowledge.failure").to_owned();
                let Some(mut paths) = picker
                    .await
                    .map_err(|_| failure())?
                    .map_err(|_| failure())?
                else {
                    return Ok(None);
                };
                let path = paths.pop().ok_or_else(failure)?;
                executor.spawn(async move { read(&path) }).await.map(Some)
            },
            move |this, cx| {
                let Some(file) = this.editor.file.take().flatten() else {
                    return;
                };
                let Some(active) = this
                    .editor
                    .active
                    .as_mut()
                    .filter(|draft| draft.original.is_none())
                else {
                    return;
                };
                let _ = handle.update(cx, |_, window, app| {
                    if active.title.read(app).value().is_empty() {
                        let title = Path::new(&file.name)
                            .file_stem()
                            .and_then(|s| s.to_str())
                            .unwrap_or(&file.name)
                            .to_owned();
                        active
                            .title
                            .update(app, |field, cx| field.set_value(title, window, cx));
                    }
                    active
                        .body
                        .update(app, |field, cx| field.set_value(file.text, window, cx));
                    active.filename = file.name;
                });
            },
        );
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reject_non_utf8_and_enforce_the_server_byte_limit() {
        assert!(decode("invalid.md".into(), vec![255]).is_err());
        assert!(decode("large.md".into(), vec![1; MAX_CONTENT_BYTES + 1]).is_err());
        assert_eq!(
            decode("note.md".into(), "\u{feff}note".as_bytes().to_vec())
                .unwrap()
                .text,
            "note"
        );
    }
}
