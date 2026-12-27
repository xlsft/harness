mod file;

use super::{Screen, Shell};
use file::{Attachment, Failure};
use gpui::{ClipboardEntry, ClipboardItem, Context, PathPromptOptions};
use harness_locales::tt;
use harness_wire::harness::llm::v1::{ContentBlock, TextBlock, content_block::Block};
use std::{path::PathBuf, rc::Rc};
use uuid::Uuid;

#[derive(Default)]
pub(super) struct Attachments {
    items: Vec<Attachment>,
    loading: Option<Rc<()>>,
    revision: Option<Uuid>,
}

impl Attachments {
    pub(super) fn loading(&self) -> bool {
        self.loading.is_some()
    }

    pub(super) fn cancel(&mut self) {
        self.loading = None;
    }

    pub(super) fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    pub(super) fn revision(&self) -> Option<Uuid> {
        self.revision
    }

    pub(super) fn names(&self) -> impl Iterator<Item = &str> {
        self.items.iter().map(|item| item.name.as_str())
    }

    fn changed(&mut self) {
        self.revision = (!self.items.is_empty()).then(Uuid::new_v4);
    }

    fn finish(
        &mut self,
        ticket: &Rc<()>,
        result: Result<Vec<Attachment>, Failure>,
    ) -> Result<(), Failure> {
        if self
            .loading
            .take_if(|current| Rc::ptr_eq(current, ticket))
            .is_none()
        {
            return Ok(());
        }
        let items = result?;
        if !items.is_empty() {
            self.items.extend(items);
            self.changed();
        }
        Ok(())
    }

    // The first text block titles the session. Keep file text after the typed prompt.
    pub(super) fn content(&self, text: String) -> Vec<ContentBlock> {
        let mut blocks = Vec::with_capacity(self.items.len() + 1);
        let mut files = Vec::new();
        for item in &self.items {
            let block = ContentBlock {
                block: Some(item.block.clone()),
            };
            if matches!(item.block, Block::Text(_)) {
                files.push(block);
            } else {
                blocks.push(block);
            }
        }
        if !text.trim().is_empty() {
            blocks.push(ContentBlock {
                block: Some(Block::Text(TextBlock {
                    text,
                    ..Default::default()
                })),
            });
        }
        blocks.extend(files);
        blocks
    }
}

enum Source {
    Files(Vec<PathBuf>),
    Images(Vec<Vec<u8>>),
}

impl Source {
    fn read(self) -> Result<Vec<Attachment>, Failure> {
        match self {
            Self::Images(images) => images.into_iter().map(Attachment::paste).collect(),
            Self::Files(paths) => paths.iter().map(|path| Attachment::read(path)).collect(),
        }
    }
}

impl Shell {
    pub(super) fn can_attach(&self) -> bool {
        matches!(self.screen, Screen::Sessions)
            && self.drafts.mode.normal()
            && !self.busy()
            && !self.drafts.attachments.loading()
    }

    pub(super) fn remove_attachment(&mut self, index: usize, cx: &mut Context<Self>) {
        if !self.can_attach() {
            return;
        }
        let files = &mut self.drafts.attachments;
        if index < files.items.len() {
            files.items.remove(index);
            files.changed();
            cx.notify();
        }
    }

    pub(super) fn paste_attachment(&mut self, item: &ClipboardItem, cx: &mut Context<Self>) {
        if !self.can_attach() {
            return;
        }
        let images = item
            .entries()
            .iter()
            .filter_map(|entry| match entry {
                ClipboardEntry::Image(image) => Some(image.bytes.clone()),
                _ => None,
            })
            .collect::<Vec<_>>();
        self.load_attachments(async move { Ok(Source::Images(images)) }, cx);
    }

    pub(super) fn attach_files(&mut self, paths: Option<Vec<PathBuf>>, cx: &mut Context<Self>) {
        if !self.can_attach() {
            return;
        }
        if let Some(paths) = paths {
            return self.load_attachments(async move { Ok(Source::Files(paths)) }, cx);
        }
        let dialog = cx.prompt_for_paths(PathPromptOptions {
            files: true,
            directories: false,
            multiple: true,
            prompt: Some(tt("composer.attachments.add").into()),
        });
        self.load_attachments(
            async move {
                let paths = dialog
                    .await
                    .map_err(|_| Failure::Read)?
                    .map_err(|_| Failure::Read)?;
                Ok(Source::Files(paths.unwrap_or_default()))
            },
            cx,
        );
    }

    fn load_attachments(
        &mut self,
        source: impl Future<Output = Result<Source, Failure>> + 'static,
        cx: &mut Context<Self>,
    ) {
        let loading = Rc::new(());
        let ticket = Rc::downgrade(&loading);
        self.drafts.attachments.loading = Some(loading);
        cx.notify();
        cx.spawn(async move |view, cx| {
            let selection = source.await;
            let Some(ticket) = ticket.upgrade() else {
                return;
            };
            let result = match selection {
                Ok(files) => {
                    cx.background_executor()
                        .spawn(async move { files.read() })
                        .await
                }
                Err(error) => Err(error),
            };
            let _ = view.update(cx, |this, cx| {
                if let Err(error) = this.drafts.attachments.finish(&ticket, result) {
                    this.error = Some(error.message().into());
                }
                cx.notify();
            });
        })
        .detach();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn files_follow_the_prompt_and_media_precedes_it() {
        let items = vec![
            Attachment::decode("a\"b.txt".into(), "🌏".as_bytes().to_vec()).unwrap(),
            Attachment::decode("report.pdf".into(), b"%PDF-1.7".to_vec()).unwrap(),
            Attachment::decode("wrong.jpg".into(), b"GIF89a".to_vec()).unwrap(),
        ];
        let attachments = Attachments {
            items,
            ..Default::default()
        };
        let content = attachments.content("review".into());
        assert_eq!(content.len(), 4);
        assert!(
            matches!(&content[0].block, Some(Block::Document(doc)) if doc.title == "report.pdf" && doc.media_type == "application/pdf")
        );
        assert!(
            matches!(&content[1].block, Some(Block::Image(img)) if img.media_type == "image/gif")
        );
        assert!(matches!(&content[2].block, Some(Block::Text(text)) if text.text == "review"));
        assert!(
            matches!(&content[3].block, Some(Block::Text(text)) if text.text == "<file name=\"a'b.txt\">\n🌏\n</file>")
        );
        assert_eq!(attachments.content("   ".into()).len(), 3);
    }

    #[test]
    fn cancelled_read_cannot_leak_into_another_draft() {
        let old = Rc::new(());
        let mut attachments = Attachments {
            loading: Some(old.clone()),
            ..Default::default()
        };
        attachments.cancel();
        let next = Rc::new(());
        attachments.loading = Some(next.clone());
        let file = Attachment::decode("a".into(), b"contents".to_vec()).unwrap();
        attachments.finish(&old, Ok(vec![file])).unwrap();
        assert!(attachments.is_empty() && attachments.loading());
        assert!(attachments.finish(&next, Err(Failure::Read)).is_err());
        assert!(!attachments.loading());
    }

    #[test]
    fn macos_clipboard_tiff_is_normalized_to_png() {
        let mut data = std::io::Cursor::new(Vec::new());
        image::DynamicImage::new_rgba8(1, 1)
            .write_to(&mut data, image::ImageFormat::Tiff)
            .unwrap();
        let file = Attachment::paste(data.into_inner()).unwrap();
        let Block::Image(block) = file.block else {
            panic!("expected clipboard bitmap")
        };
        assert_eq!(block.media_type, "image/png");
        assert_eq!(
            image::guess_format(&block.data).unwrap(),
            image::ImageFormat::Png
        );
    }

    #[test]
    fn unsupported_and_oversized_files_are_rejected() {
        for bytes in [vec![0xff], vec![0], vec![b'a'; 1024 * 1024 + 1]] {
            assert!(Attachment::decode("input".into(), bytes).is_err());
        }
        assert!(Attachment::paste(b"text".to_vec()).is_err());
    }
}
