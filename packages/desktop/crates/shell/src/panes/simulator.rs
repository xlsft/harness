//! Local simulator selection, lifecycle and screen controls.
mod input;
#[cfg(test)]
#[path = "simulator/test/fixtures/lifecycle.rs"]
mod lifecycle;
mod live;
mod screen;

use super::{PaneContext, resource::Resource};
use gpui::{AnyView, App, Context, FocusHandle, Render, Task, Window, div, prelude::*};
use harness_locales::tt;
use harness_ui::{Surface, Theme, button, icon_button, menu_item, pane};
use harness_wire::harness::agent::v1::{
    BootSimulatorRequest, ListSimulatorsRequest, ListSimulatorsResponse, ShutdownSimulatorRequest,
    SimulatorDevice, simulator_input_request::Input,
};

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Simulator>| {
        let focus = cx.focus_handle().tab_stop(true);
        cx.on_blur(&focus, window, |this, _, _| this.cancel_gesture())
            .detach();
        cx.on_release_in(window, |this, window, cx| {
            this.surface.clear(Some(window), cx)
        })
        .detach();
        let mut pane = Simulator {
            ctx,
            focus,
            devices: Resource::default(),
            selected: String::new(),
            action: Operation::List,
            surface: Surface::default(),
            pending: input::Pending::default(),
            stream: None,
            notice: None,
            activity_timer: None,
        };
        pane.refresh(Operation::List, cx);
        pane
    })
    .into()
}

#[derive(Clone, Copy, PartialEq)]
enum Operation {
    List,
    Boot,
    Shutdown,
}

struct Simulator {
    ctx: PaneContext,
    focus: FocusHandle,
    devices: Resource<ListSimulatorsResponse>,
    selected: String,
    action: Operation,
    surface: Surface,
    pending: input::Pending,
    stream: Option<live::Live>,
    notice: Option<String>,
    activity_timer: Option<(i64, Task<()>)>,
}

fn preferred<'a>(devices: &'a [SimulatorDevice], selected: &str) -> Option<&'a SimulatorDevice> {
    devices
        .iter()
        .find(|device| device.udid == selected)
        .or_else(|| devices.iter().find(|device| device.state == "Booted"))
        .or_else(|| devices.first())
}

impl Simulator {
    fn local(&self) -> bool {
        self.ctx
            .session
            .as_ref()
            .and_then(|session| session.read().ok())
            .is_some_and(|session| {
                !session.ended()
                    && session.info().is_some_and(|info| {
                        !info.remote && !info.id.is_empty() && info.id == self.ctx.session_id
                    })
            })
    }

    fn choices(&self) -> &[SimulatorDevice] {
        self.devices
            .data()
            .filter(|list| list.unavailable_reason.is_empty())
            .map_or(&[], |list| list.devices.as_slice())
    }

    fn refresh(&mut self, action: Operation, cx: &mut Context<Self>) {
        if !self.local() || self.devices.loading() {
            return;
        }
        if action != Operation::List {
            let Some(device) = self
                .choices()
                .iter()
                .find(|device| device.udid == self.selected)
            else {
                return;
            };
            if self.selected.is_empty()
                || (action == Operation::Shutdown) != (device.state == "Booted")
            {
                return;
            }
            self.stop(cx);
        }
        let udid = self.selected.clone();
        let service = self.ctx.service.clone();
        self.action = action;
        self.notice = None;
        self.devices.refresh_then(
            cx,
            |this| &mut this.devices,
            async move {
                match action {
                    Operation::Boot => {
                        service
                            .boot_simulator(BootSimulatorRequest { udid })
                            .await?;
                    }
                    Operation::Shutdown => {
                        service
                            .shutdown_simulator(ShutdownSimulatorRequest { udid })
                            .await?;
                    }
                    Operation::List => {}
                }
                service.list_simulators(ListSimulatorsRequest {}).await
            },
            |this, cx| {
                let next = preferred(this.choices(), &this.selected)
                    .map(|device| device.udid.clone())
                    .unwrap_or_default();
                this.select(next, cx);
            },
        );
    }

    fn stop(&mut self, cx: &mut Context<Self>) {
        self.stream = None;
        self.pending = input::Pending::default();
        self.surface.clear(None, cx);
        self.notice = None;
    }

    fn select(&mut self, udid: String, cx: &mut Context<Self>) {
        if self.devices.loading() || !self.local() {
            return;
        }
        let booted = !udid.is_empty()
            && self
                .choices()
                .iter()
                .any(|device| device.udid == udid && device.state == "Booted");
        if self.selected != udid || !booted {
            self.stop(cx);
            self.selected = udid;
        }
        if booted && self.stream.is_none() {
            self.watch(cx);
        }
        cx.notify();
    }

    fn toolbar(&self, theme: Theme, cx: &Context<Self>) -> impl IntoElement {
        let pending = self.devices.loading();
        let mut bar = pane::toolbar(theme);
        if let Some(current) = self
            .choices()
            .iter()
            .find(|device| device.udid == self.selected)
        {
            let menu = pane::select_menu("device", current.name.clone(), theme)
                .disabled(pending)
                .items(self.choices().iter().map(|device| {
                    let id = device.udid.clone();
                    menu_item(device.name.clone())
                        .description(format!("{} · {}", device.runtime_name, device.state))
                        .selected(id == self.selected)
                        .on_click(cx.listener(move |this, _, _, cx| this.select(id.clone(), cx)))
                }));
            bar = bar.child(div().flex_1().min_w_0().child(menu));
            let (action, label) = if current.state == "Booted" {
                for (name, icon, label) in [
                    ("home", "dot", tt("simulator.device.home")),
                    ("lock", "lock", tt("simulator.device.lock")),
                ] {
                    bar = bar.child(
                        icon_button(name, icon, label, theme)
                            .hit_size(30.)
                            .disabled(self.stream.is_none())
                            .on_click(cx.listener(move |this, _, _, cx| {
                                this.send(Input::Button(name.into()), cx)
                            })),
                    );
                }
                (Operation::Shutdown, tt("simulator.device.shutdown"))
            } else {
                (
                    Operation::Boot,
                    if pending && self.action == Operation::Boot {
                        tt("simulator.device.booting")
                    } else {
                        tt("simulator.device.boot")
                    },
                )
            };
            bar = bar.child(
                button("power", label, theme)
                    .disabled(pending || self.selected.is_empty())
                    .on_click(cx.listener(move |this, _, _, cx| this.refresh(action, cx))),
            );
        }
        bar.child(
            icon_button("refresh", "refresh", tt("common.action.refresh"), theme)
                .disabled(pending)
                .on_click(cx.listener(|this, _, _, cx| this.refresh(Operation::List, cx))),
        )
    }
}

impl Render for Simulator {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let frame = pane::frame(theme);
        if !self.local() {
            self.devices.clear();
            self.stop(cx);
            return frame.child(pane::empty(
                "phone",
                tt("simulator.status.localOnly"),
                "",
                theme,
            ));
        }
        let frame = frame.child(self.toolbar(theme, cx));
        if let Some(error) = self.devices.error().or(self.notice.as_deref()) {
            let retry = pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.refresh(Operation::List, cx)),
            );
            if !self.surface.ready() {
                return frame.child(retry);
            }
            return frame.child(retry).child(self.screen(theme, cx));
        }
        if self.surface.ready() {
            return frame.child(self.screen(theme, cx));
        }
        if self.stream.is_some() || self.devices.loading() {
            return frame.child(pane::loading(theme));
        }
        let title = if self
            .devices
            .data()
            .is_some_and(|list| !list.unavailable_reason.is_empty())
        {
            tt("simulator.status.noXcode")
        } else if self.choices().is_empty() {
            tt("simulator.status.empty")
        } else {
            tt("simulator.status.stopped")
        };
        frame.child(pane::empty("phone", title, "", theme))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserve_selection_then_prefer_a_running_phone() {
        let mut devices = [
            SimulatorDevice {
                udid: "one".into(),
                state: "Shutdown".into(),
                ..Default::default()
            },
            SimulatorDevice {
                udid: "two".into(),
                state: "Booted".into(),
                ..Default::default()
            },
        ];
        assert_eq!(preferred(&devices, "one").unwrap().udid, "one");
        assert_eq!(preferred(&devices, "old").unwrap().udid, "two");
        devices[1].state = "Shutdown".into();
        assert_eq!(preferred(&devices, "").unwrap().udid, "one");
        assert!(preferred(&[], "").is_none());
    }
}
