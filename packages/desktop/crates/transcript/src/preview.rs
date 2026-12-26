//! Local, first-frame previews for embedded message and tool images.

use std::{
    hash::{DefaultHasher, Hash, Hasher},
    sync::Arc,
};

use gpui::{AnyElement, App, Context, RenderImage, Task, Window, div, img, prelude::*, px};
use harness_locales::tt;
use harness_ui::{PREVIEW_BYTES, Theme, decode_preview, row, spinner};
use harness_wire::harness::llm::v1::{ImageBlock, content_block::Block};
use harness_workspace::ToolCall;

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
        let decode = cx.background_spawn(async move {
            decode_preview(
                &source.media_type,
                &source.data,
                2 * PREVIEW_WIDTH,
                2 * PREVIEW_HEIGHT,
            )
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

#[cfg(test)]
mod tests {
    use super::*;
    use image::ImageFormat;
    use std::io::Cursor;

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
}
