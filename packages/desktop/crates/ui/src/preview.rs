//! Bounded decoding for embedded raster images and streamed frames.

use gpui::RenderImage;
use image::{Frame, ImageFormat, ImageReader, Limits};
use std::{io::Cursor, sync::Arc};

/// Maximum encoded size of a single frame submitted for local decoding.
pub const PREVIEW_BYTES: usize = 8 * 1024 * 1024;
const PREVIEW_EDGE: u32 = 8192;
const PREVIEW_ALLOCATION: u64 = 64 * 1024 * 1024;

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
}
