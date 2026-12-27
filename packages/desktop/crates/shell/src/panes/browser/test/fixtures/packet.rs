use serde_json::json;

pub(in super::super) fn encoded(tab: &str, width: u32, height: u32) -> Vec<u8> {
    let mut png = std::io::Cursor::new(Vec::new());
    image::RgbaImage::new(1, 1)
        .write_to(&mut png, image::ImageFormat::Png)
        .unwrap();
    envelope(tab, width, height, "image/png", &png.into_inner())
}

pub(in super::super) fn envelope(
    tab: &str,
    width: u32,
    height: u32,
    mime: &str,
    payload: &[u8],
) -> Vec<u8> {
    let header = json!({"tab":tab, "width":width, "height":height, "mime":mime}).to_string();
    let mut packet = (header.len() as u32).to_be_bytes().to_vec();
    packet.extend(header.as_bytes());
    packet.extend_from_slice(payload);
    packet
}
