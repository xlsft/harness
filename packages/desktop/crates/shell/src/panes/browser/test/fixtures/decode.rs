//! CPU-only comparison against the generic unscaled preview decoder.
use super::*;
use harness_ui::{PREVIEW_BYTES, decode_frame, decode_preview};
use image::{ColorType, ImageDecoder, ImageFormat, ImageReader};
use std::io::Cursor;

const MIME: &str = "image/jpeg";

fn check_components(data: &[u8], expected: ColorType) {
    let reader = ImageReader::with_format(Cursor::new(data), ImageFormat::Jpeg);
    assert_eq!(reader.into_decoder().unwrap().color_type(), expected);
}

#[test]
fn browser_jpeg_rejects_oversized_decoded_rasters_even_when_both_edges_fit() {
    // Modify only the baseline frame header so the test never needs a 72 MB fixture.
    let mut data = sample(1, 131, 33, false);
    let marker = data
        .windows(2)
        .position(|bytes| bytes == [0xff, 0xc0])
        .unwrap();
    data[marker + 5..marker + 7].copy_from_slice(&4000u16.to_be_bytes());
    data[marker + 7..marker + 9].copy_from_slice(&6000u16.to_be_bytes());
    let reader = ImageReader::with_format(Cursor::new(&data), ImageFormat::Jpeg);
    let decoder = reader.into_decoder().unwrap();
    assert_eq!(decoder.dimensions(), (6000, 4000));
    assert_eq!(decoder.total_bytes(), 72_000_000);
    assert!(decode_frame(MIME, &data).is_none());
}

#[gpui::test(seed = 14)]
fn browser_jpeg_rejects_oversized_and_late_packets_without_losing_the_first_gray_frame(
    cx: &mut TestAppContext,
) {
    let (width, height) = (131, 33);
    let rgb = sample(1, width, height, false);
    let gray = sample(2, width, height, true);
    check_components(&rgb, ColorType::Rgb8);
    check_components(&gray, ColorType::L8);
    let frame = |tab: &str, data: &[u8]| Frame::Binary(envelope(tab, width, height, MIME, data));
    let reference = |data: &[u8]| {
        decode_preview(MIME, data, width, height)
            .unwrap()
            .as_bytes(0)
            .unwrap()
            .to_vec()
    };
    let mut viewer = viewer(cx, CAPACITY);
    viewer.cx.run_until_parked();
    let commits = Rc::new(RefCell::new(Vec::new()));
    viewer.pane.update(viewer.cx, |pane, _| {
        let observed = commits.clone();
        pane.surface.probe = Some(Probe {
            offered: 0,
            displaced: 0,
            commit: Box::new(move |image| {
                observed
                    .borrow_mut()
                    .push(image.as_bytes(0).unwrap().to_vec())
            }),
        });
    });
    viewer.out.try_send(frame("a", &rgb)).unwrap();
    viewer.cx.run_until_parked();
    let mut oversized = rgb.clone();
    oversized.resize(PREVIEW_BYTES + 1, 0);
    viewer.out.try_send(frame("a", &oversized)).unwrap();
    viewer.cx.run_until_parked();
    drop(oversized);
    assert_eq!(commits.borrow().as_slice(), &[reference(&rgb)]);
    // Keep the sole B frame pending through multiple complete queues of old A frames.
    let mut transition = vec![
        Frame::Text(
            json!({"type":"state","state":{"sessionId":"s","activeTabId":"b"}}).to_string(),
        ),
        frame("b", &gray),
    ];
    transition.extend((0..COUNT).map(|_| frame("a", &rgb)));
    stream(&mut viewer, transition);
    let Command::Query(Query::ListBrowserTabs(call)) = viewer.requests.try_recv().unwrap() else {
        panic!("expected active tab lookup")
    };
    assert_eq!(commits.borrow().len(), 1);
    viewer.pane.read_with(viewer.cx, |pane, _| {
        assert!(pane.surface.dimensions().is_none());
        assert_eq!(pane.surface.probe.as_ref().unwrap().offered, 2);
    });
    call.reply
        .try_send(Ok(ListBrowserTabsResponse {
            state: Some(state("b", "https://example.org/b")),
        }))
        .unwrap();
    viewer.cx.run_until_parked();
    assert_eq!(
        commits.borrow().as_slice(),
        &[reference(&rgb), reference(&gray)]
    );
    viewer.out.try_send(frame("b", &rgb)).unwrap();
    viewer.cx.run_until_parked();
    assert_eq!(
        commits.borrow().as_slice(),
        &[reference(&rgb), reference(&gray), reference(&rgb)]
    );
}

// Measure the JPEG codec alone, the generic conversion and the stream conversion.
// Both complete paths include RenderImage construction. No scheduling or upload.
#[test]
#[ignore = "release-only CPU decode comparison"]
fn browser_framebench_decode() {
    let (width, height) = (WIDTH * SCALE, HEIGHT * SCALE);
    for (grayscale, color) in [(false, ColorType::Rgb8), (true, ColorType::L8)] {
        let frames: Vec<_> = (0..CAPACITY)
            .map(|id| sample(id as u8, width, height, grayscale))
            .collect();
        let mut phases: [Vec<Duration>; 3] = Default::default();
        for data in &frames {
            check_components(data, color);
            let old = decode_preview(MIME, data, width, height).unwrap();
            let new = decode_frame(MIME, data).unwrap();
            assert_eq!(old.as_bytes(0), new.as_bytes(0));
        }
        for index in 0..COUNT {
            let data = &frames[index % frames.len()];
            // Alternate order so the same decoder does not always get hot input.
            for step in 0..phases.len() {
                let phase = (index + step) % phases.len();
                let start = Instant::now();
                let elapsed = match phase {
                    0 => {
                        let pixels =
                            image::load_from_memory_with_format(data, ImageFormat::Jpeg).unwrap();
                        std::hint::black_box(&pixels);
                        start.elapsed()
                    }
                    _ => {
                        let image = if phase == 1 {
                            decode_preview(MIME, data, width, height)
                        } else {
                            decode_frame(MIME, data)
                        }
                        .unwrap();
                        std::hint::black_box(&image);
                        start.elapsed()
                    }
                };
                phases[phase].push(elapsed);
            }
        }
        for (phase, mut times) in ["codec", "preview", "stream"].into_iter().zip(phases) {
            times.sort_unstable();
            let us = |p: usize| times[(COUNT * p).div_ceil(100) - 1].as_micros();
            println!(
                "browser_decode phase={phase} color={color:?} raster={width}x{height} samples={COUNT} p50_us={} p95_us={} p99_us={} max_us={}",
                us(50),
                us(95),
                us(99),
                us(100)
            );
        }
    }
}
