use harness_locales::tt;
use harness_wire::harness::llm::v1::{DocumentBlock, ImageBlock, TextBlock, content_block::Block};
use std::{
    fs::File,
    io::{Cursor, Read},
    path::Path,
};

const MAX_BYTES: usize = 50 * 1024 * 1024;
const MAX_TEXT_BYTES: usize = 1024 * 1024;

pub(super) struct Attachment {
    pub(super) name: String,
    pub(super) block: Block,
}

#[derive(Debug)]
pub(super) enum Failure {
    Read,
    Unsupported,
    Large,
    LargeText,
}

impl Failure {
    pub(super) fn message(&self) -> &'static str {
        match self {
            Self::Read => tt("composer.attachments.readError"),
            Self::Unsupported => tt("composer.attachments.unsupported"),
            Self::Large => tt("composer.attachments.fileTooLarge"),
            Self::LargeText => tt("composer.attachments.textTooLarge"),
        }
    }
}

fn media_type(data: &[u8]) -> Option<&'static str> {
    match image::guess_format(data).ok()? {
        image::ImageFormat::Png => Some("image/png"),
        image::ImageFormat::Jpeg => Some("image/jpeg"),
        image::ImageFormat::Gif => Some("image/gif"),
        image::ImageFormat::WebP => Some("image/webp"),
        _ => None,
    }
}

impl Attachment {
    pub(super) fn read(path: &Path) -> Result<Self, Failure> {
        if !path.is_absolute() || !path.is_file() {
            return Err(Failure::Read);
        }
        let name = path
            .file_name()
            .ok_or(Failure::Read)?
            .to_string_lossy()
            .into_owned();
        let file = File::open(path).map_err(|_| Failure::Read)?;
        let mut data = Vec::new();
        file.take(MAX_BYTES as u64 + 1)
            .read_to_end(&mut data)
            .map_err(|_| Failure::Read)?;
        Self::decode(name, data)
    }

    pub(super) fn paste(mut data: Vec<u8>) -> Result<Self, Failure> {
        if data.len() > MAX_BYTES {
            return Err(Failure::Large);
        }
        // macOS frequently provides a TIFF representation of a copied bitmap.
        if matches!(
            image::guess_format(&data),
            Ok(image::ImageFormat::Tiff | image::ImageFormat::Bmp)
        ) {
            let mut reader = image::ImageReader::new(Cursor::new(data))
                .with_guessed_format()
                .map_err(|_| Failure::Unsupported)?;
            let mut limits = image::Limits::default();
            limits.max_alloc = Some(4 * MAX_BYTES as u64);
            reader.limits(limits);
            let decoded = reader.decode().map_err(|_| Failure::Unsupported)?;
            let mut png = Cursor::new(Vec::new());
            decoded
                .write_to(&mut png, image::ImageFormat::Png)
                .map_err(|_| Failure::Unsupported)?;
            data = png.into_inner();
        }
        let kind = media_type(&data).ok_or(Failure::Unsupported)?;
        Self::decode(format!("clipboard.{}", &kind["image/".len()..]), data)
    }

    pub(super) fn decode(name: String, data: Vec<u8>) -> Result<Self, Failure> {
        if data.len() > MAX_BYTES {
            return Err(Failure::Large);
        }
        let block = if let Some(media_type) = media_type(&data) {
            Block::Image(ImageBlock {
                media_type: media_type.into(),
                data,
                ..Default::default()
            })
        } else if data.starts_with(b"%PDF-") {
            Block::Document(DocumentBlock {
                media_type: "application/pdf".into(),
                title: name.clone(),
                data,
                ..Default::default()
            })
        } else {
            if data.len() > MAX_TEXT_BYTES {
                return Err(Failure::LargeText);
            }
            if data.contains(&0) {
                return Err(Failure::Unsupported);
            }
            let text = String::from_utf8(data).map_err(|_| Failure::Unsupported)?;
            Block::Text(TextBlock {
                text: format!(
                    "<file name=\"{}\">\n{}\n</file>",
                    name.replace('"', "'"),
                    text.trim_start_matches('\u{feff}')
                ),
                ..Default::default()
            })
        };
        Ok(Self { name, block })
    }
}
