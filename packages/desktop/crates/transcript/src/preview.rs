use harness_wire::harness::llm::v1::{ImageBlock, content_block::Block};
use harness_workspace::ToolCall;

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
}
