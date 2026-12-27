//! A slow decoder must never hold up socket control messages or the other surface.

use super::{Browser, Surface};
use async_channel::{Receiver, Sender};
use gpui::{Context, RenderImage, Size, Task, Window, prelude::*, size};
use harness_ui::decode_frame;
use serde_json::Value;
use std::sync::Arc;

#[cfg(test)]
mod tests;

struct Packet {
    tab: String,
    css: Size<f32>,
    mime: String,
    bytes: Vec<u8>,
    offset: usize,
}

fn split(bytes: &[u8]) -> Option<(Value, &[u8])> {
    let (size, payload) = bytes.split_at_checked(4)?;
    let length = u32::from_be_bytes(size.try_into().ok()?) as usize;
    let (header, data) = payload.split_at_checked(length)?;
    Some((serde_json::from_slice(header).ok()?, data))
}

impl Packet {
    fn parse(bytes: Vec<u8>) -> Option<Self> {
        let (header, data) = split(&bytes)?;
        let dimension = |key: &str| {
            let value = header[key].as_f64()? as f32;
            (value > 0. && value.is_finite()).then_some(value)
        };
        Some(Self {
            tab: header["tab"].as_str()?.to_owned(),
            css: size(dimension("width")?, dimension("height")?),
            mime: header["mime"].as_str().unwrap_or("image/jpeg").to_owned(),
            offset: bytes.len() - data.len(),
            bytes,
        })
    }

    fn payload(&self) -> &[u8] {
        &self.bytes[self.offset..]
    }

    fn decode(self) -> Option<(String, Size<f32>, Arc<RenderImage>)> {
        let image = decode_frame(&self.mime, self.payload())?;
        Some((self.tab, self.css, image))
    }
}

pub(super) struct Decoder {
    latest: Sender<Packet>,
    _worker: Task<()>,
}

impl Surface {
    fn offer(&mut self, packet: Packet, start: impl FnOnce(Receiver<Packet>) -> Task<()>) {
        let decoder = self.decoder.get_or_insert_with(|| {
            let (latest, frames) = async_channel::bounded(1);
            Decoder {
                latest,
                _worker: start(frames),
            }
        });
        let _ = decoder.latest.force_send(packet);
    }
}

impl Browser {
    pub(in super::super) fn target_surface(&mut self, tab: &str) -> Option<&mut Surface> {
        let current = self.tab().is_some_and(|active| active.tab_id == tab);
        if let Some(tools) = self.inspector.as_mut().filter(|tools| tools.tab == tab) {
            return Some(&mut tools.surface);
        }
        current.then_some(&mut self.surface)
    }

    pub(in super::super) fn receive(
        &mut self,
        bytes: Vec<u8>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some(packet) = Packet::parse(bytes) else {
            return;
        };
        self.check_frame(&packet.tab, packet.css, cx);
        let Some(surface) = self.target_surface(&packet.tab) else {
            return;
        };
        surface.offer(packet, |frames| {
            cx.spawn_in(window, async move |pane, cx| {
                while let Ok(packet) = frames.recv().await {
                    let Some((tab, css, image)) =
                        cx.background_spawn(async move { packet.decode() }).await
                    else {
                        continue;
                    };
                    // Clearing a surface also invalidates work from a previous connection to the same tab.
                    if frames.is_closed() {
                        break;
                    }
                    if pane
                        .update_in(cx, |pane, window, cx| {
                            if let Some(surface) = pane.target_surface(&tab) {
                                surface.css = css;
                                surface.frame.replace(image, Some(window), cx);
                                cx.notify();
                            }
                        })
                        .is_err()
                    {
                        break;
                    }
                }
            })
        });
    }
}
