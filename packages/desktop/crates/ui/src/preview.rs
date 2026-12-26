//! Bounded decoding for embedded raster images and streamed frames.

use crate::{Theme, row, spinner};
use gpui::{AnyElement, App, Context, RenderImage, Task, Window, div, img, prelude::*, px};
use harness_locales::tt;
use image::{Frame, ImageFormat, ImageReader, Limits};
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
    bytes: usize,
    count: usize,
}

impl Default for Previews {
    fn default() -> Self {
        Self {
            bytes: 2 * PREVIEW_BYTES,
            count: PREVIEW_BATCH,
        }
    }
}

impl Previews {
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
        theme: Theme,
        window: &mut Window,
        cx: &mut App,
    ) -> AnyElement {
        if !self.reserve(data.len()) {
            return tt("preview.image.unavailable").into_any_element();
        }
        let mut key = DefaultHasher::new();
        (index, self.count, media_type, data).hash(&mut key);
        let key = key.finish();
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
            State::Loading { .. } => view.child(
                row()
                    .gap_2()
                    .child(spinner(("loading-image", key), 14., theme.muted))
                    .child(tt("preview.image.loading")),
            ),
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
    let mut reader = ImageReader::with_format(Cursor::new(data), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(PREVIEW_EDGE);
    limits.max_image_height = Some(PREVIEW_EDGE);
    limits.max_alloc = Some(PREVIEW_ALLOCATION);
    reader.limits(limits);
    let image = reader.decode().ok()?;
    let image = if let Some((width, height)) = bounds
        && (image.width() > width || image.height() > height)
    {
        image.thumbnail(width, height)
    } else {
        image
    };
    let mut pixels = image.into_rgba8();
    // GPUI uploads BGRA pixels to its atlas.
    for pixel in pixels.pixels_mut() {
        pixel.0.swap(0, 2);
    }
    Some(Arc::new(RenderImage::new([Frame::new(pixels)])))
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
    fn rejected_sources_never_fall_back_to_a_resource_or_another_decoder() {
        assert!(decode_frame("image/png", &png(PREVIEW_EDGE + 1)).is_none());
        for invalid in ["image/svg+xml", "image/jpeg", "https://example.org/"] {
            assert!(decode_frame(invalid, &png(1)).is_none());
        }
        assert!(decode_frame("image/png", b"https://example.org/image.png").is_none());
    }
    #[gpui::test]
    fn replacing_a_row_releases_its_preview(cx: &mut gpui::TestAppContext) {
        struct View(Vec<u8>);
        impl Render for View {
            fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
                div().child(Previews::default().render(
                    0,
                    "image/png",
                    &self.0,
                    Theme::dark(),
                    window,
                    cx,
                ))
            }
        }
        let (view, cx) = cx.add_window_view(|_, _| View(png(8)));
        cx.run_until_parked();
        assert!(cx.debug_bounds("inline-preview").is_some());
        view.update(cx, |view, cx| {
            view.0.clear();
            cx.notify();
        });
        cx.run_until_parked();
        assert!(cx.debug_bounds("inline-preview").is_none());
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
