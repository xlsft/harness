//! Both tasks and queued input belong to a single device selection.
use super::{PaneContext, Simulator};
use gpui::{AsyncApp, Context, Task, WeakEntity, prelude::*};
use harness_locales::tt;
use harness_ui::decode_frame;
use harness_wire::harness::agent::v1::{
    SimulatorInputRequest, WatchSimulatorRequest, simulator_input_request::Input,
};

const INPUT_CAPACITY: usize = 32;

pub(super) struct Live {
    _frames: Task<()>,
    _writer: Task<()>,
    input: async_channel::Sender<Input>,
}

impl Simulator {
    pub(super) fn watch(&mut self, cx: &mut Context<Self>) {
        let ctx = self.ctx.clone();
        let udid = self.selected.clone();
        let frames = cx.spawn(async move |owner, cx| {
            let result = read_frames(&ctx, &udid, &owner, cx).await;
            let _ = owner.update(cx, |this, cx| {
                if this.selected == udid {
                    this.stop(cx);
                    this.notice = Some(
                        result
                            .err()
                            .unwrap_or_else(|| tt("simulator.error.stream").into()),
                    );
                    cx.notify();
                }
            });
        });

        let service = self.ctx.service.clone();
        let udid = self.selected.clone();
        let (input, commands) = async_channel::bounded(INPUT_CAPACITY);
        let writer = cx.spawn(async move |owner, cx| {
            while let Ok(input) = commands.recv().await {
                if !owner
                    .update(cx, |this, _| this.local() && this.selected == udid)
                    .unwrap_or(false)
                {
                    break;
                }
                let request = SimulatorInputRequest {
                    udid: udid.clone(),
                    input: Some(input),
                };
                if let Err(error) = service.simulator_input(request).await {
                    let _ = owner.update(cx, |this, cx| {
                        if this.selected == udid {
                            this.notice = Some(error);
                            cx.notify();
                        }
                    });
                }
            }
        });
        self.stream = Some(Live {
            _frames: frames,
            _writer: writer,
            input,
        });
    }

    pub(super) fn send(&mut self, input: Input, cx: &mut Context<Self>) {
        if let Some(stream) = &self.stream
            && self.local()
            && stream.input.try_send(input).is_err()
        {
            self.notice = Some(tt("simulator.error.input").into());
            cx.notify();
        }
    }
}

async fn read_frames(
    ctx: &PaneContext,
    udid: &str,
    owner: &WeakEntity<Simulator>,
    cx: &mut AsyncApp,
) -> Result<(), String> {
    let mut stream = ctx
        .service
        .watch_simulator(WatchSimulatorRequest {
            udid: udid.to_owned(),
            interval_ms: 0,
        })
        .await?;
    while let Some(frame) = stream.next().await? {
        let image = cx
            .background_spawn(async move { decode_frame("image/jpeg", &frame.jpeg) })
            .await
            .ok_or_else(|| tt("simulator.error.stream").to_owned())?;
        if !owner
            .update(cx, |this, cx| {
                if !this.local() || this.selected != udid {
                    return false;
                }
                this.surface.replace(image, None, cx);
                cx.notify();
                true
            })
            .unwrap_or(false)
        {
            break;
        }
    }
    Ok(())
}
