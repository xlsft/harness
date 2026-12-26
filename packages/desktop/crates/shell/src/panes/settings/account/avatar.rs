use super::Account;
use base64::{Engine, engine::general_purpose::STANDARD};
use gpui::{Context, Div, Image, ImageFormat, PathPromptOptions, img, prelude::*, px};
use harness_locales::tt;
use harness_ui::{button, row};
use harness_wire::harness::auth::v1::UpdateMeRequest;
use image::{
    DynamicImage, ImageDecoder, ImageReader, Limits, codecs::jpeg::JpegEncoder,
    imageops::FilterType,
};
use std::{io::Cursor, path::Path, sync::Arc};

const MAX_SIDE: u32 = 256;
const MAX_BYTES: usize = 200 * 1024;

fn encode(picture: DynamicImage) -> Option<String> {
    let side = picture.width().min(picture.height()).min(MAX_SIDE);
    if side == 0 {
        return None;
    }
    let square = picture
        .resize_to_fill(side, side, FilterType::Lanczos3)
        .to_rgba8();
    let square = DynamicImage::ImageRgba8(square);
    let mut webp = Cursor::new(Vec::new());
    square.write_to(&mut webp, image::ImageFormat::WebP).ok()?;
    if webp.get_ref().len() <= MAX_BYTES {
        return Some(format!(
            "data:image/webp;base64,{}",
            STANDARD.encode(webp.into_inner())
        ));
    }
    let rgb = square.to_rgb8();
    for quality in [90, 80, 65, 50] {
        let mut jpeg = Vec::new();
        JpegEncoder::new_with_quality(&mut jpeg, quality)
            .encode_image(&rgb)
            .ok()?;
        if jpeg.len() <= MAX_BYTES {
            return Some(format!("data:image/jpeg;base64,{}", STANDARD.encode(jpeg)));
        }
    }
    None
}

fn read(path: &Path) -> Option<String> {
    if !path.is_absolute() || !path.is_file() {
        return None;
    }
    let mut reader = ImageReader::open(path).ok()?.with_guessed_format().ok()?;
    if !matches!(
        reader.format(),
        Some(image::ImageFormat::Png | image::ImageFormat::Jpeg | image::ImageFormat::WebP)
    ) {
        return None;
    }
    let mut limits = Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits.clone());
    let mut decoder = reader.into_decoder().ok()?;
    limits.reserve(decoder.total_bytes()).ok()?;
    decoder.set_limits(limits).ok()?;
    let orientation = decoder.orientation().ok()?;
    let mut picture = DynamicImage::from_decoder(decoder).ok()?;
    picture.apply_orientation(orientation);
    encode(picture)
}

fn preview(data: &str) -> Option<Arc<Image>> {
    let (mime, payload) = data.strip_prefix("data:")?.split_once(";base64,")?;
    let format = match mime {
        "image/png" => ImageFormat::Png,
        "image/webp" => ImageFormat::Webp,
        "image/jpeg" => ImageFormat::Jpeg,
        _ => return None,
    };
    if payload.len() > MAX_BYTES.div_ceil(3) * 4 {
        return None;
    }
    let bytes = STANDARD.decode(payload).ok()?;
    let detected = image::guess_format(&bytes).ok()?;
    if bytes.len() > MAX_BYTES || detected.to_mime_type() != mime {
        return None;
    }
    let (width, height) = ImageReader::with_format(Cursor::new(&bytes), detected)
        .into_dimensions()
        .ok()?;
    if width > MAX_SIDE || height > MAX_SIDE {
        return None;
    }
    Some(Arc::new(Image::from_bytes(format, bytes)))
}

impl Account {
    pub(super) fn refresh_picture(&mut self) {
        self.picture = self.profile.data().and_then(|user| preview(&user.image));
    }

    fn change_avatar(&mut self, remove: bool, cx: &mut Context<Self>) {
        if self.profile.loading() {
            return;
        }
        let Some(user) = self.profile.data().cloned() else {
            return;
        };
        let picker = (!remove).then(|| {
            cx.prompt_for_paths(PathPromptOptions {
                files: true,
                directories: false,
                multiple: false,
                prompt: Some(tt("account.avatar.add").into()),
            })
        });
        let executor = cx.background_executor().clone();
        let service = self.ctx.service.clone();
        self.profile.refresh_then(
            cx,
            |this| &mut this.profile,
            async move {
                let failure = || tt("account.avatar.error").to_string();
                let image = if let Some(dialog) = picker {
                    let Some(mut files) = dialog
                        .await
                        .map_err(|_| failure())?
                        .map_err(|_| failure())?
                    else {
                        return Ok(user);
                    };
                    let path = files.pop().ok_or_else(failure)?;
                    executor
                        .spawn(async move { read(&path) })
                        .await
                        .ok_or_else(failure)?
                } else {
                    String::new()
                };
                service
                    .update_me(UpdateMeRequest {
                        name: None,
                        image: Some(image),
                    })
                    .await?
                    .user
                    .ok_or_else(failure)
            },
            |this, _| this.refresh_picture(),
        );
    }

    pub(super) fn picture_actions(&self, has_picture: bool, cx: &mut Context<Self>) -> Div {
        let busy = self.profile.loading();
        row()
            .flex_wrap()
            .gap_2()
            .when_some(self.picture.clone(), |line, image| {
                line.child(img(image).size(px(56.)))
            })
            .child(
                button(
                    "choose-avatar",
                    if !has_picture {
                        tt("account.avatar.add")
                    } else {
                        tt("account.avatar.change")
                    },
                )
                .disabled(busy)
                .on_click(cx.listener(|this, _, _, cx| this.change_avatar(false, cx))),
            )
            .when(has_picture, |line| {
                line.child(
                    button("remove-avatar", tt("account.avatar.remove"))
                        .disabled(busy)
                        .on_click(cx.listener(|this, _, _, cx| this.change_avatar(true, cx))),
                )
            })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn avatars_are_square_bounded_and_never_upscaled() {
        for (width, height, side) in [(16, 8, 8), (300, 400, 256)] {
            let url = encode(DynamicImage::new_rgba8(width, height)).unwrap();
            let image = preview(&url).unwrap();
            assert!(image.bytes.len() <= MAX_BYTES);
            let decoded = image::load_from_memory(&image.bytes).unwrap();
            assert_eq!((decoded.width(), decoded.height()), (side, side));
        }
        assert!(preview("https://example.test/untrusted").is_none());
        assert!(preview("data:image/svg+xml;base64,AAAA").is_none());
    }
}
