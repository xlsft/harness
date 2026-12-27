//! Stable-size socket overload fixture. No compositor, transport, network or presentation clock.
use super::super::super::surface::{fixtures::envelope, stream::Probe};
use super::{
    Command, Frame, ListBrowserTabsResponse, Query, TestAppContext, Viewer, state, viewer,
};
use gpui::{RenderImage, size};
use image::{Rgb, RgbImage, codecs::jpeg::JpegEncoder};
use serde_json::json;
use std::{
    cell::RefCell,
    rc::Rc,
    time::{Duration, Instant},
};

#[path = "decode.rs"]
mod decode;

const WIDTH: u32 = 1280;
const HEIGHT: u32 = 800;
const SCALE: u32 = 2;
const CAPACITY: usize = 4;
const COUNT: usize = 120;

// Keep the viewport fixed. Encode a unique ID into eight aligned grayscale blocks,
// then read it from the decoded raster immediately before surface replacement.
fn jpeg(id: u8) -> Vec<u8> {
    sample(id, WIDTH * SCALE, HEIGHT * SCALE, false)
}

fn sample(id: u8, width: u32, height: u32, grayscale: bool) -> Vec<u8> {
    let raster = RgbImage::from_fn(width, height, |x, y| {
        if y < 16 && x < 128 {
            return Rgb([if id & (1 << (x / 16)) == 0 { 16 } else { 240 }; 3]);
        }
        let row = y + u32::from(id) * 8;
        let shade = if row % 24 < 3 || x % 96 < 2 { 172 } else { 31 };
        Rgb([shade, (x / 8) as u8, (row / 4) as u8])
    });
    let mut jpeg = Vec::new();
    let mut encoder = JpegEncoder::new_with_quality(&mut jpeg, 85);
    if grayscale {
        encoder
            .encode_image(&image::imageops::grayscale(&raster))
            .unwrap();
    } else {
        encoder.encode_image(&raster).unwrap();
    }
    jpeg
}

fn packet(tab: &str, id: u8) -> Frame {
    Frame::Binary(envelope(tab, WIDTH, HEIGHT, "image/jpeg", &jpeg(id)))
}

fn id(image: &RenderImage) -> usize {
    let pixels = image.as_bytes(0).unwrap();
    assert_eq!(pixels.len(), (WIDTH * HEIGHT * SCALE * SCALE * 4) as usize);
    (0..8).fold(0, |value, bit| {
        let pixel = 8 * (WIDTH * SCALE) as usize + bit * 16 + 8;
        value | (usize::from(pixels[pixel * 4] > 128) << bit)
    })
}

struct Feed {
    attempts: Vec<Instant>,
    blocked: usize,
    wait: Duration,
    elapsed: Duration,
}

// A full queue awaits the real consumer. Never park the executor between sends.
fn stream(viewer: &mut Viewer<'_>, frames: Vec<Frame>) -> Feed {
    let sender = viewer.out.clone();
    let (done, result) = async_channel::bounded(1);
    let start = Instant::now();
    let _producer = viewer.cx.update(|_, cx| {
        cx.spawn(async move |_| {
            let mut attempts = Vec::with_capacity(frames.len());
            let mut blocked = 0;
            let mut wait = Duration::ZERO;
            for frame in frames {
                let attempt = Instant::now();
                attempts.push(attempt);
                match sender.try_send(frame) {
                    Ok(()) => {}
                    Err(async_channel::TrySendError::Full(frame)) => {
                        blocked += 1;
                        assert!(sender.send(frame).await.is_ok());
                        wait += attempt.elapsed();
                    }
                    Err(async_channel::TrySendError::Closed(_)) => panic!("viewer disconnected"),
                }
            }
            done.try_send((attempts, blocked, wait)).unwrap();
        })
    });
    viewer.cx.run_until_parked();
    let elapsed = start.elapsed();
    let (attempts, blocked, wait) = result.try_recv().expect("stalled producer");
    assert!(blocked > 0);
    assert!(viewer.out.is_empty());
    Feed {
        attempts,
        blocked,
        wait,
        elapsed,
    }
}

#[gpui::test(seed = 14)]
fn mixed_pressure_drains_shift_wheel_and_release_before_the_delayed_tab(cx: &mut TestAppContext) {
    use super::{attach_viewer, fixture, frame};
    use crate::panes::browser::navigation::tabs::toolbar_with;
    use gpui::{KeyUpEvent, Keystroke, Modifiers, ScrollDelta, ScrollWheelEvent, point, px};
    use serde_json::Value;

    let (pane, cx) = toolbar_with(cx, |browser| browser.preview = None);
    let mut live = attach_viewer(pane, cx, fixture(), CAPACITY);
    live.cx.update(|window, _| window.activate_window());
    assert!(live.out.try_send(frame("a", 720)).is_ok());
    live.cx.run_until_parked();
    live.pane
        .update_in(live.cx, |browser, window, _| browser.focus.focus(window));
    live.cx.run_until_parked();
    let center = |cx: &mut gpui::VisualTestContext| {
        cx.debug_bounds("browser-page")
            .expect("painted browser frame")
            .center()
    };
    let at = center(live.cx);
    let wheel = |position, shift| ScrollWheelEvent {
        position,
        delta: ScrollDelta::Pixels(point(px(0.), px(-0.75))),
        modifiers: Modifiers {
            shift,
            ..Default::default()
        },
        ..Default::default()
    };
    let read = |commands: &async_channel::Receiver<Frame>| {
        let Frame::Text(text) = commands.try_recv().expect("expected viewer command") else {
            panic!("unexpected binary input")
        };
        serde_json::from_str::<Value>(&text).unwrap()
    };
    let select = json!({"type":"switchTab","tab":"b"});
    live.cx.simulate_keystrokes("shift-a");
    for _ in 0..COUNT {
        live.cx.simulate_event(wheel(at, true));
    }
    // Keep the command reader stalled while the foreground frame producer
    // repeatedly fills its independent socket-output queue.
    stream(&mut live, (0..COUNT).map(|_| frame("a", 720)).collect());
    assert_eq!(live.commands.capacity(), Some(CAPACITY));
    assert_eq!(live.commands.len(), CAPACITY - 1);
    live.pane.update(live.cx, |browser, cx| {
        assert_eq!(browser.held_keys(), 1);
        assert!(!browser.send(select.clone(), cx));
    });
    live.cx.simulate_event(KeyUpEvent {
        keystroke: Keystroke::parse("shift-a").unwrap(),
    });
    live.pane.update(live.cx, |browser, cx| {
        assert_eq!(browser.held_keys(), 0);
        assert!(browser.backlog.pending_release(None));
        assert!(browser.send(select.clone(), cx));
    });
    let down = read(&live.commands);
    assert_eq!(down["event"], "down");
    assert_eq!(down["code"], "KeyA");
    assert_eq!(down["modifiers"], 8);
    let first = read(&live.commands);
    live.cx
        .background_executor
        .advance_clock(Duration::from_millis(8));
    live.cx.run_until_parked();
    assert!(live.commands.is_full());
    let mut distance = 0.;
    for command in [first, read(&live.commands), read(&live.commands)] {
        assert_eq!(command["event"], "wheel");
        assert_eq!(command["modifiers"], 8);
        distance += command["deltaY"].as_f64().unwrap();
    }
    assert_eq!(distance, COUNT as f64 * 0.75);
    let up = read(&live.commands);
    assert_eq!(up["event"], "up");
    assert_eq!(up["code"], down["code"]);
    assert_eq!(read(&live.commands), select);
    assert!(live.commands.is_empty());

    let mut transition = vec![
        Frame::Text(
            json!({"type":"state","state":{"sessionId":"s","activeTabId":"b"}}).to_string(),
        ),
        frame("b", 640),
    ];
    transition.extend((0..COUNT).map(|_| frame("a", 720)));
    stream(&mut live, transition);
    live.pane.read_with(live.cx, |browser, _| {
        assert!(browser.state.is_none());
        assert!(browser.surface.dimensions().is_none());
        assert!(browser.backlog.is_empty());
    });
    live.cx.simulate_event(wheel(at, false));
    assert!(live.commands.is_empty());
    let Command::Query(Query::ListBrowserTabs(call)) = live.requests.try_recv().unwrap() else {
        panic!("expected tab approval")
    };
    call.reply
        .try_send(Ok(ListBrowserTabsResponse {
            state: Some(state("b", "https://example.org/b")),
        }))
        .unwrap();
    live.cx.run_until_parked();
    live.pane.read_with(live.cx, |browser, _| {
        assert!(browser.switching.is_none());
        assert_eq!(browser.surface.dimensions(), Some(size(640., 480.)));
    });
    let current = center(live.cx);
    live.cx.simulate_event(wheel(current, false));
    let resumed = read(&live.commands);
    assert_eq!(resumed["event"], "wheel");
    assert_eq!(resumed["modifiers"], 0);
    assert!((resumed["x"].as_f64().unwrap() - 320.).abs() < 0.5);
    assert!(live.commands.is_empty());
}

type Commits = Rc<RefCell<Vec<(usize, Instant)>>>;

fn instrument(cx: &mut TestAppContext) -> (Viewer<'_>, Commits) {
    let viewer = viewer(cx, CAPACITY);
    viewer.cx.run_until_parked();
    let commits = Rc::new(RefCell::new(Vec::with_capacity(COUNT + 1)));
    viewer.pane.update(viewer.cx, |pane, _| {
        let commits = commits.clone();
        pane.surface.probe = Some(Probe {
            offered: 0,
            displaced: 0,
            commit: Box::new(move |image| commits.borrow_mut().push((id(image), Instant::now()))),
        });
    });
    (viewer, commits)
}

// Fixed-size single frames and bursts use the same decoder probe as continuous pressure.
// Timings end at commit, before GPU upload. Payload generation is outside the timed region.
#[gpui::test(seed = 14)]
#[ignore = "release-only browser stream measurement"]
fn browser_framebench(cx: &mut TestAppContext) {
    let (viewer, commits) = instrument(cx);
    let images: Vec<_> = (0..=CAPACITY).map(|i| jpeg(i as u8)).collect();
    let frame = |index: usize| {
        Frame::Binary(envelope(
            "a",
            WIDTH,
            HEIGHT,
            "image/jpeg",
            &images[index % images.len()],
        ))
    };
    let first = frame(CAPACITY);
    let start = Instant::now();
    assert!(viewer.out.try_send(first).is_ok());
    viewer.cx.run_until_parked();
    let first_us = {
        let observed = commits.borrow();
        assert_eq!(observed.len(), 1);
        assert_eq!(observed[0].0, CAPACITY);
        observed[0].1.duration_since(start).as_micros()
    };
    println!(
        "browser_framebench css={WIDTH}x{HEIGHT} scale={SCALE} jpeg_quality=85 bytes={} first_static_us={first_us}",
        images[CAPACITY].len()
    );
    for run in 1..=3 {
        for burst in [1, CAPACITY] {
            commits.borrow_mut().clear();
            let mut times = Vec::with_capacity(COUNT);
            let mut elapsed = Duration::ZERO;
            for sample in 0..COUNT {
                let first = sample * burst;
                let frames: Vec<_> = (first..first + burst).map(frame).collect();
                let start = Instant::now();
                for packet in frames {
                    assert!(viewer.out.try_send(packet).is_ok());
                }
                assert_eq!(viewer.out.len(), burst);
                viewer.cx.run_until_parked();
                elapsed += start.elapsed();
                assert!(viewer.out.is_empty());
                let observed = commits.borrow();
                let &(tag, at) = observed.last().unwrap();
                assert_eq!(tag, (first + burst - 1) % images.len());
                times.push(at.checked_duration_since(start).unwrap());
            }
            times.sort_unstable();
            let us = |p: usize| times[(COUNT * p).div_ceil(100) - 1].as_micros();
            println!(
                "browser_framebench run={run} burst={burst} submitted={} committed={} batches_per_second={:.2} enqueue_to_commit_p50_us={} enqueue_to_commit_p95_us={} enqueue_to_commit_p99_us={} enqueue_to_commit_worst_us={}",
                COUNT * burst,
                commits.borrow().len(),
                COUNT as f64 / elapsed.as_secs_f64(),
                us(50),
                us(95),
                us(99),
                us(100)
            );
        }
    }
}

#[gpui::test(seed = 14)]
#[ignore = "release-only sustained pressure measurement"]
fn browser_framebench_stable_pressure(cx: &mut TestAppContext) {
    let (mut viewer, commits) = instrument(cx);
    let live = stream(
        &mut viewer,
        (0..COUNT).map(|n| packet("a", n as u8)).collect(),
    );
    let displaced = viewer.pane.read_with(viewer.cx, |pane, _| {
        assert_eq!(
            pane.surface.dimensions(),
            Some(size(WIDTH as f32, HEIGHT as f32))
        );
        let probe = pane.surface.probe.as_ref().unwrap();
        assert_eq!(probe.offered, COUNT);
        probe.displaced
    });
    let committed = commits.borrow().len();
    assert_eq!(committed + displaced, COUNT);
    let mut latencies = Vec::with_capacity(committed);
    {
        let observed = commits.borrow();
        assert!(observed.windows(2).all(|pair| pair[0].0 < pair[1].0));
        assert_eq!(observed.last().unwrap().0, COUNT - 1);
        for &(frame, at) in observed.iter() {
            latencies.push(at.checked_duration_since(live.attempts[frame]).unwrap());
        }
    }
    latencies.sort_unstable();
    let us = |p: usize| latencies[(latencies.len() * p).div_ceil(100) - 1].as_micros();
    println!(
        "browser_pressure css={WIDTH}x{HEIGHT} scale={SCALE} submitted={COUNT} committed={committed} decoder_replaced={displaced} full={} blocked_us={} drain_us={} committed_enqueue_p50_us={} committed_enqueue_p95_us={} committed_enqueue_p99_us={} committed_enqueue_max_us={}",
        live.blocked,
        live.wait.as_micros(),
        live.elapsed.as_micros(),
        us(50),
        us(95),
        us(99),
        us(100)
    );

    let mut transition = vec![
        Frame::Text(
            json!({"type":"state","state":{"sessionId":"s","activeTabId":"b"}}).to_string(),
        ),
        packet("b", COUNT as u8),
    ];
    let mut stale_packets = (0..COUNT).map(|n| packet("a", (n + COUNT + 1) as u8));
    transition.extend(stale_packets.by_ref().take(COUNT - CAPACITY));
    let stale = stream(&mut viewer, transition);
    let Command::Query(Query::ListBrowserTabs(call)) = viewer.requests.try_recv().unwrap() else {
        panic!("expected active tab lookup")
    };
    assert!(viewer.requests.is_empty());
    assert_eq!(commits.borrow().len(), committed);
    viewer.pane.read_with(viewer.cx, |pane, _| {
        assert!(pane.surface.dimensions().is_none());
        assert_eq!(pane.surface.probe.as_ref().unwrap().offered, COUNT);
    });
    let snapshot = ListBrowserTabsResponse {
        state: Some(state("b", "https://example.org/b")),
    };
    // The ready snapshot must also make progress with all incoming slots occupied.
    for packet in stale_packets {
        assert!(viewer.out.try_send(packet).is_ok());
    }
    assert!(viewer.out.is_full());
    let approved = Instant::now();
    call.reply.try_send(Ok(snapshot)).unwrap();
    viewer.cx.run_until_parked();
    assert!(viewer.out.is_empty());
    let observed = commits.borrow();
    assert_eq!(observed.len(), committed + 1);
    let &(last, at) = observed.last().unwrap();
    assert_eq!(last, COUNT);
    viewer.pane.read_with(viewer.cx, |pane, _| {
        let probe = pane.surface.probe.as_ref().unwrap();
        assert_eq!(probe.offered, COUNT + 1);
        assert_eq!(probe.displaced, displaced);
        assert_eq!(
            pane.surface.dimensions(),
            Some(size(WIDTH as f32, HEIGHT as f32))
        );
    });
    println!(
        "browser_pressure stale_submitted={COUNT} stale_offered=0 full={} blocked_us={} preapproval_drain_us={} b_enqueue_to_commit_us={} approval_to_commit_us={}",
        stale.blocked,
        stale.wait.as_micros(),
        stale.elapsed.as_micros(),
        at.duration_since(stale.attempts[1]).as_micros(),
        at.duration_since(approved).as_micros()
    );
}
