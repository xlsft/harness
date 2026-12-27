//! Bounded decoding for embedded raster images and streamed frames.

use crate::{Theme, loading_row};
use gpui::{AnyElement, App, Context, RenderImage, Task, Window, div, img, prelude::*, px};
use harness_locales::tt;
use image::{
    ColorType, DynamicImage, Frame, ImageDecoder, ImageFormat, ImageReader, Limits, RgbaImage,
    codecs::jpeg::JpegDecoder,
};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::{io::Cursor, sync::Arc};

/// Maximum encoded size of a single frame submitted for local decoding.
pub const PREVIEW_BYTES: usize = 8 * 1024 * 1024;
const PREVIEW_EDGE: u32 = 8192;
const PREVIEW_ALLOCATION: u64 = 64 * 1024 * 1024;

const PREVIEW_HEIGHT: u32 = 420;
const PREVIEW_WIDTH: u32 = 800;
// Keep an entire DemoRecording response visible within one virtual row.
const PREVIEW_BATCH: usize = 6;

/// Bound work even when a single virtual row contains a large batch of screenshots.
pub struct Previews {
    revision: Option<u64>,
    bytes: usize,
    count: usize,
}

impl Default for Previews {
    fn default() -> Self {
        Self {
            revision: None,
            bytes: 2 * PREVIEW_BYTES,
            count: PREVIEW_BATCH,
        }
    }
}

impl Previews {
    /// Start a batch whose immutable source has a revision scoped to this view and row.
    /// Change the revision on replacement, even for images of the same encoded size.
    pub fn for_revision(revision: u64) -> Self {
        Self {
            revision: Some(revision),
            ..Self::default()
        }
    }

    fn key(&self, owner: u64, index: usize, media_type: &str, data: &[u8]) -> u64 {
        let mut key = DefaultHasher::new();
        (
            owner,
            index,
            self.count,
            media_type,
            data.len(),
            self.revision,
        )
            .hash(&mut key);
        // Unknown owners may mutate bytes in place. Never use a pointer as identity.
        if self.revision.is_none() {
            data.hash(&mut key);
        }
        key.finish()
    }

    fn reserve(&mut self, size: usize) -> bool {
        if size == 0 || size > PREVIEW_BYTES || size > self.bytes || self.count == 0 {
            return false;
        }
        self.count -= 1;
        self.bytes -= size;
        true
    }

    /// Render one embedded raster preview for the given row and share its decoding task across frames.
    pub fn render(
        &mut self,
        index: usize,
        media_type: &str,
        data: &[u8],
        window: &mut Window,
        cx: &mut App,
    ) -> AnyElement {
        let theme = Theme::current();

        if !self.reserve(data.len()) {
            return tt("preview.image.unavailable").into_any_element();
        }
        let key = self.key(window.current_view().as_u64(), index, media_type, data);
        let state = window.use_keyed_state(("inline-image", key), cx, |window, cx| {
            State::load(media_type.to_owned(), data.to_vec(), window, cx)
        });
        let view = div().max_w_full().border_1().border_color(theme.line);
        match state.read(cx) {
            State::Ready(image) => view.debug_selector(|| "inline-preview".into()).child(
                img(image.clone())
                    .max_w_full()
                    .max_h(px(PREVIEW_HEIGHT as f32)),
            ),
            State::Loading { .. } => view.child(loading_row(
                ("loading-image", key),
                tt("preview.image.loading"),
            )),
            State::Unavailable => view.child(tt("preview.image.unavailable")),
        }
        .into_any_element()
    }
}

enum State {
    Loading { _task: Task<()> },
    Ready(Arc<RenderImage>),
    Unavailable,
}

impl State {
    fn load(media_type: String, data: Vec<u8>, window: &Window, cx: &mut Context<Self>) -> Self {
        cx.on_release_in(window, |state, window, cx| {
            if let Self::Ready(image) = state {
                cx.drop_image(image.clone(), Some(window));
            }
        })
        .detach();
        let decode = cx.background_spawn(async move {
            decode_preview(&media_type, &data, 2 * PREVIEW_WIDTH, 2 * PREVIEW_HEIGHT)
        });
        Self::Loading {
            _task: cx.spawn(async move |state, cx| {
                let image = decode.await;
                let _ = state.update(cx, |state, cx| {
                    *state = image.map_or(Self::Unavailable, Self::Ready);
                    cx.notify();
                });
            }),
        }
    }
}

/// Decode one local raster frame at its native size on a background executor.
/// Drop the old frame from GPUI's image atlas on replacement or release.
pub fn decode_frame(media_type: &str, data: &[u8]) -> Option<Arc<RenderImage>> {
    decode(media_type, data, None)
}

/// Decode and downsample a local first frame to the requested physical pixel bounds.
pub fn decode_preview(
    media_type: &str,
    data: &[u8],
    width: u32,
    height: u32,
) -> Option<Arc<RenderImage>> {
    if width == 0 || height == 0 {
        return None;
    }
    decode(media_type, data, Some((width, height)))
}

fn decode(media_type: &str, data: &[u8], bounds: Option<(u32, u32)>) -> Option<Arc<RenderImage>> {
    if data.is_empty() || data.len() > PREVIEW_BYTES {
        return None;
    }
    let format = match media_type {
        "image/png" => ImageFormat::Png,
        "image/jpeg" => ImageFormat::Jpeg,
        "image/gif" => ImageFormat::Gif,
        "image/webp" => ImageFormat::WebP,
        _ => return None,
    };
    let mut limits = Limits::default();
    limits.max_image_width = Some(PREVIEW_EDGE);
    limits.max_image_height = Some(PREVIEW_EDGE);
    limits.max_alloc = Some(PREVIEW_ALLOCATION);
    let pixels = if format == ImageFormat::Jpeg && bounds.is_none() {
        jpeg_frame(data, limits)?
    } else {
        let mut reader = ImageReader::with_format(Cursor::new(data), format);
        reader.limits(limits);
        let image = reader.decode().ok()?;
        let image = if let Some((width, height)) = bounds
            && (image.width() > width || image.height() > height)
        {
            image.thumbnail(width, height)
        } else {
            image
        };
        bgra(image)
    };
    Some(Arc::new(RenderImage::new([Frame::new(pixels)])))
}

fn jpeg_frame(data: &[u8], mut limits: Limits) -> Option<RgbaImage> {
    let mut decoder = JpegDecoder::new(Cursor::new(data)).ok()?;
    // Match ImageReader::decode's allocation and dimension checks before decoding.
    limits.reserve(decoder.total_bytes()).ok()?;
    decoder.set_limits(limits).ok()?;
    if decoder.color_type() != ColorType::Rgb8 {
        return Some(bgra(DynamicImage::from_decoder(decoder).ok()?));
    }
    let (width, height) = decoder.dimensions();
    let count = width as usize * height as usize;
    let mut pixels = RgbaImage::new(width, height);
    let bytes: &mut [u8] = &mut pixels;
    decoder.read_image(&mut bytes[..count * 3]).ok()?;
    // Expand backwards so the destination never overwrites an unread RGB triple.
    for i in (0..count).rev() {
        let (src, dst) = (3 * i, 4 * i);
        let pixel = [bytes[src + 2], bytes[src + 1], bytes[src], 255];
        bytes[dst..dst + 4].copy_from_slice(&pixel);
    }
    Some(pixels)
}

fn bgra(image: DynamicImage) -> RgbaImage {
    let mut pixels = image.into_rgba8();
    // GPUI uploads BGRA pixels to its atlas.
    for pixel in pixels.pixels_mut() {
        pixel.0.swap(0, 2);
    }
    pixels
}

#[cfg(test)]
mod tests {
    use super::*;

    fn png(width: u32) -> Vec<u8> {
        let mut data = Cursor::new(Vec::new());
        image::RgbaImage::from_pixel(width, 1, image::Rgba([1, 2, 3, 255]))
            .write_to(&mut data, ImageFormat::Png)
            .unwrap();
        data.into_inner()
    }

    #[test]
    fn preview_uses_bgra_and_stays_within_the_display_budget() {
        let image = decode_frame("image/png", &png(1)).unwrap();
        assert_eq!(image.as_bytes(0), Some([3, 2, 1, 255].as_slice()));
        assert_eq!(image.frame_count(), 1);
        let data = png(3200);
        assert_eq!(
            decode_frame("image/png", &data).unwrap().size(0).width.0,
            3200
        );
        assert_eq!(
            decode_preview("image/png", &data, 1600, 840)
                .unwrap()
                .size(0)
                .width
                .0,
            1600
        );
    }

    #[test]
    fn streamed_jpeg_matches_the_original_preview_path_byte_for_byte() {
        for (width, height) in [(1, 1), (2, 1), (3, 1), (17, 13), (319, 181)] {
            let colors = image::RgbImage::from_fn(width, height, |x, y| {
                image::Rgb([(x * 29) as u8, (y * 13) as u8, (x + y * 31 + 127) as u8])
            });
            let colors = DynamicImage::ImageRgb8(colors);
            for source in [colors.grayscale(), colors] {
                let mut data = Cursor::new(Vec::new());
                source.write_to(&mut data, ImageFormat::Jpeg).unwrap();
                let data = data.into_inner();
                let frame = decode_frame("image/jpeg", &data).unwrap();
                let reference = decode_preview("image/jpeg", &data, width, height).unwrap();
                assert_eq!(frame.size(0), reference.size(0));
                assert_eq!(frame.as_bytes(0), reference.as_bytes(0));
            }
        }
    }

    #[test]
    fn native_jpeg_checks_limits_and_rejects_invalid_payloads() {
        let mut data = Cursor::new(Vec::new());
        image::RgbImage::new(PREVIEW_EDGE + 1, 1)
            .write_to(&mut data, ImageFormat::Jpeg)
            .unwrap();
        assert!(decode_frame("image/jpeg", data.get_ref()).is_none());
        assert!(decode_frame("image/jpeg", b"invalid").is_none());
        let mut limits = Limits::default();
        limits.max_alloc = Some(1);
        assert!(jpeg_frame(data.get_ref(), limits).is_none());
    }

    #[test]
    fn rejected_sources_never_fall_back_to_a_resource_or_another_decoder() {
        assert!(decode_frame("image/png", &png(PREVIEW_EDGE + 1)).is_none());
        for invalid in ["image/svg+xml", "image/jpeg", "https://example.org/"] {
            assert!(decode_frame(invalid, &png(1)).is_none());
        }
        assert!(decode_frame("image/png", b"https://example.org/image.png").is_none());
    }
    #[gpui::test]
    fn replacing_a_row_releases_its_preview(cx: &mut gpui::TestAppContext) {
        struct View(Vec<u8>, u64);
        impl Render for View {
            fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
                // GPUI retains selector bounds, so each revision gets a distinct origin.
                div()
                    .pt(px(self.1 as f32))
                    .child(Previews::for_revision(self.1).render(
                        0,
                        "image/png",
                        &self.0,
                        window,
                        cx,
                    ))
            }
        }
        let (view, cx) = cx.add_window_view(|_, _| View(png(8), 1));
        cx.run_until_parked();
        assert_eq!(
            cx.debug_bounds("inline-preview").map(|bounds| bounds.top()),
            Some(px(1.))
        );
        view.update(cx, |view, cx| {
            // Keep the allocation, MIME and size identical while replacing the content.
            view.0.fill(0);
            view.1 += 1;
            cx.notify();
        });
        cx.run_until_parked();
        assert_ne!(
            cx.debug_bounds("inline-preview").map(|bounds| bounds.top()),
            Some(px(2.))
        );
        view.update(cx, |view, cx| {
            view.0 = png(8);
            view.1 += 1;
            cx.notify();
        });
        cx.run_until_parked();
        assert_eq!(
            cx.debug_bounds("inline-preview").map(|bounds| bounds.top()),
            Some(px(3.))
        );
        view.update(cx, |view, cx| {
            view.0.clear();
            view.1 += 1;
            cx.notify();
        });
        cx.run_until_parked();
        assert_ne!(
            cx.debug_bounds("inline-preview").map(|bounds| bounds.top()),
            Some(px(4.))
        );
    }

    #[test]
    fn immutable_batches_use_revisions_and_slots_instead_of_scanning_pixels() {
        let key = |batch: &Previews, bytes: &[u8]| batch.key(1, 7, "image/png", bytes);
        let mut batch = Previews::for_revision(1);
        let first = key(&batch, b"abc");
        assert_eq!(first, key(&batch, b"xyz"));
        assert_ne!(first, key(&Previews::for_revision(2), b"xyz"));
        assert_ne!(first, batch.key(2, 7, "image/png", b"abc"));
        assert_ne!(first, batch.key(1, 8, "image/png", b"abc"));
        assert_ne!(first, batch.key(1, 7, "image/jpeg", b"abc"));
        assert!(batch.reserve(3));
        assert_ne!(first, key(&batch, b"abc"));
        let unversioned = Previews::default();
        assert_ne!(key(&unversioned, b"abc"), key(&unversioned, b"xyz"));
    }

    #[test]
    fn one_row_never_queues_more_than_its_budget() {
        let mut previews = Previews::default();
        let block = png(1);
        for _ in 0..PREVIEW_BATCH {
            assert!(previews.reserve(block.len()));
        }
        let remaining = previews.bytes;
        assert!(!previews.reserve(block.len()));
        assert_eq!(previews.bytes, remaining);
        assert_eq!(previews.count, 0);
        let mut previews = Previews {
            bytes: 1,
            ..Default::default()
        };
        assert!(!previews.reserve(block.len()));
        assert_eq!(previews.count, PREVIEW_BATCH);
    }
}
