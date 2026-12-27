use serde_json::json;

pub(in super::super) fn encoded(tab: &str, width: u32, height: u32) -> Vec<u8> {
    let header = json!({"tab":tab, "width":width, "height":height, "mime":"image/png"}).to_string();
    let mut packet = (header.len() as u32).to_be_bytes().to_vec();
    packet.extend(header.as_bytes());
    let mut png = std::io::Cursor::new(Vec::new());
    image::RgbaImage::new(1, 1)
        .write_to(&mut png, image::ImageFormat::Png)
        .unwrap();
    packet.extend(png.into_inner());
    packet
}
