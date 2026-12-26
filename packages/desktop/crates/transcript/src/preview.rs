//! Local, first-frame previews for embedded message and tool images.

use std::{
    hash::{DefaultHasher, Hash, Hasher},
    io::Cursor,
    sync::Arc,
};

use gpui::{AnyElement, App, Context, RenderImage, Task, Window, div, img, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, row, spinner};
use harness_wire::harness::llm::v1::{ImageBlock, content_block::Block};
use harness_workspace::ToolCall;
use image::{Frame, ImageFormat, ImageReader, Limits};

const PREVIEW_BYTES: usize = 8 * 1024 * 1024;
const PREVIEW_EDGE: u32 = 8192;
const PREVIEW_ALLOCATION: u64 = 64 * 1024 * 1024;
const PREVIEW_HEIGHT: u32 = 420;
const PREVIEW_WIDTH: u32 = 800;
// Keep an entire DemoRecording response visible within one virtual row.
const PREVIEW_BATCH: usize = 6;

/// Find inline results even when a tool returned no text blocks.
pub(super) fn images(call: ToolCall<'_>) -> impl Iterator<Item = &ImageBlock> {
    call.finished
        .into_iter()
        .flat_map(|result| &result.content)
        .filter_map(|part| match &part.block {
            Some(Block::Image(image)) => Some(image),
            _ => None,
        })
}

/// Bound work even when a single virtual row contains a large batch of screenshots.
pub(super) struct Previews {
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

    pub(super) fn render(
        &mut self,
        index: usize,
        block: &ImageBlock,
        theme: Theme,
        window: &mut Window,
        cx: &mut App,
    ) -> AnyElement {
        if !self.reserve(block.data.len()) {
            return tt("Image unavailable").into_any_element();
        }
        let mut key = DefaultHasher::new();
        (index, self.count, block).hash(&mut key);
        let key = key.finish();
        let state = window.use_keyed_state(("inline-image", key), cx, |window, cx| {
            State::load(block.clone(), window, cx)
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
                    .child(tt("Loading image…")),
            ),
            State::Unavailable => view.child(tt("Image unavailable")),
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
    fn load(source: ImageBlock, window: &Window, cx: &mut Context<Self>) -> Self {
        cx.on_release_in(window, |state, window, cx| {
            if let Self::Ready(image) = state {
                cx.drop_image(image.clone(), Some(window));
            }
        })
        .detach();
        let decode = cx.background_spawn(async move { decode(&source) });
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

fn decode(source: &ImageBlock) -> Option<Arc<RenderImage>> {
    let format = match source.media_type.as_str() {
        "image/png" => ImageFormat::Png,
        "image/jpeg" => ImageFormat::Jpeg,
        "image/gif" => ImageFormat::Gif,
        "image/webp" => ImageFormat::WebP,
        _ => return None,
    };
    let mut reader = ImageReader::with_format(Cursor::new(&source.data), format);
    let mut limits = Limits::default();
    limits.max_image_width = Some(PREVIEW_EDGE);
    limits.max_image_height = Some(PREVIEW_EDGE);
    limits.max_alloc = Some(PREVIEW_ALLOCATION);
    reader.limits(limits);
    let image = reader.decode().ok()?;
    let image = if image.width() > 2 * PREVIEW_WIDTH || image.height() > 2 * PREVIEW_HEIGHT {
        image.thumbnail(2 * PREVIEW_WIDTH, 2 * PREVIEW_HEIGHT)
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

    fn png(width: u32) -> ImageBlock {
        let mut data = Cursor::new(Vec::new());
        image::RgbaImage::from_pixel(width, 1, image::Rgba([1, 2, 3, 255]))
            .write_to(&mut data, ImageFormat::Png)
            .unwrap();
        ImageBlock {
            media_type: "image/png".into(),
            data: data.into_inner(),
            ..Default::default()
        }
    }

    #[gpui::test]
    fn replacing_a_row_releases_its_preview(cx: &mut gpui::TestAppContext) {
        struct View(ImageBlock);
        impl Render for View {
            fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
                div().child(Previews::default().render(0, &self.0, Theme::dark(), window, cx))
            }
        }
        let (view, cx) = cx.add_window_view(|_, _| View(png(8)));
        cx.run_until_parked();
        assert!(cx.debug_bounds("inline-preview").is_some());
        view.update(cx, |view, cx| {
            view.0.data.clear();
            cx.notify();
        });
        cx.run_until_parked();
        assert!(cx.debug_bounds("inline-preview").is_none());
    }

    #[test]
    fn image_only_tool_results_preserve_the_original_blocks() {
        use harness_wire::harness::{agent::v1::ToolCallFinished, llm::v1::ContentBlock};

        let finish = ToolCallFinished {
            content: vec![
                ContentBlock {
                    block: Some(Block::Image(png(2))),
                },
                ContentBlock {
                    block: Some(Block::Image(png(1))),
                },
            ],
            ..Default::default()
        };
        let call = ToolCall {
            finished: Some(&finish),
            ..Default::default()
        };
        assert!(images(ToolCall::default()).next().is_none());
        assert_eq!(images(call).collect::<Vec<_>>(), [&png(2), &png(1)]);
    }

    #[test]
    fn preview_uses_bgra_and_stays_within_the_display_budget() {
        let image = decode(&png(1)).unwrap();
        assert_eq!(image.as_bytes(0), Some([3, 2, 1, 255].as_slice()));
        assert_eq!(image.frame_count(), 1);
        assert_eq!(decode(&png(3200)).unwrap().size(0).width.0, 1600);
    }

    #[test]
    fn one_row_never_queues_more_than_its_budget() {
        let mut previews = Previews::default();
        let block = png(1);
        for _ in 0..PREVIEW_BATCH {
            assert!(previews.reserve(block.data.len()));
        }
        let remaining = previews.bytes;
        assert!(!previews.reserve(block.data.len()));
        assert_eq!(previews.bytes, remaining);
        assert_eq!(previews.count, 0);
        let mut previews = Previews {
            bytes: 1,
            ..Default::default()
        };
        assert!(!previews.reserve(block.data.len()));
        assert_eq!(previews.count, PREVIEW_BATCH);
    }

    #[test]
    fn rejected_sources_never_fall_back_to_a_resource_or_another_decoder() {
        assert!(decode(&png(PREVIEW_EDGE + 1)).is_none());
        let mut image = png(1);
        for invalid in ["image/svg+xml", "image/jpeg", "https://example.org/"] {
            image.media_type = invalid.into();
            assert!(decode(&image).is_none());
        }
        image.media_type = "image/png".into();
        image.data = b"https://example.org/image.png".to_vec();
        assert!(decode(&image).is_none());
    }
}
