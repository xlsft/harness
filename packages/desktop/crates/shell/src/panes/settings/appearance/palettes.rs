use super::preview;
use crate::{Shell, preferences::ModeChanged};
use gpui::{
    App, AppContext, Context, Div, Entity, Global, Render, ScrollHandle, Stateful, Task, Window,
    div, prelude::*, px,
};
use harness_locales::tt;
use harness_ui::{PALETTES, Palette, Theme, column, icon, list_action, pane, row, tooltip};
use std::sync::Arc;

type Writer = Arc<dyn Fn(&str, &str, &str) -> std::io::Result<()> + Send + Sync>;

struct Installed(Entity<Picker>);
impl Global for Installed {}

pub(super) struct Picker {
    save: Writer,
    pending: Option<Task<()>>,
    failed: bool,
}

impl Shell {
    /// Restore local light and dark palettes before mounting the first window.
    pub fn install_palettes(
        light: &str,
        dark: &str,
        save: fn(&str, &str) -> std::io::Result<()>,
        cx: &mut App,
    ) {
        Self::install_appearance(
            Theme::mode(),
            light,
            dark,
            move |_, light, dark| save(light, dark),
            cx,
        );
    }

    /// Restore the last device mode and persist changes together with the local palette IDs.
    pub fn install_appearance(
        mode: &str,
        light: &str,
        dark: &str,
        save: impl Fn(&str, &str, &str) -> std::io::Result<()> + Send + Sync + 'static,
        cx: &mut App,
    ) {
        Theme::set_mode(mode);
        Theme::set_palette("light", light, cx);
        Theme::set_palette("dark", dark, cx);
        let picker = cx.new(|cx: &mut Context<Picker>| {
            cx.observe_global::<ModeChanged>(|picker, cx| picker.persist(cx))
                .detach();
            cx.on_app_quit(|picker, _| {
                let pending = picker.pending.take();
                async move {
                    if let Some(write) = pending {
                        write.await;
                    }
                }
            })
            .detach();
            Picker {
                save: Arc::new(save),
                pending: None,
                failed: false,
            }
        });
        cx.set_global(Installed(picker));
    }
}

pub(super) fn picker(cx: &App) -> Option<Entity<Picker>> {
    cx.try_global::<Installed>()
        .map(|installed| installed.0.clone())
}

fn choices() -> (&'static str, &'static str) {
    (Theme::palette("light"), Theme::palette("dark"))
}

impl Picker {
    fn choose(&mut self, palette: &Palette, cx: &mut Context<Self>) {
        if Theme::set_palette(palette.mode, palette.id, cx) {
            self.persist(cx);
        }
    }

    fn persist(&mut self, cx: &mut Context<Self>) {
        cx.notify();
        if self.pending.is_some() {
            return;
        }
        self.failed = false;
        let save = self.save.clone();
        self.pending = Some(cx.spawn(async move |picker, cx| {
            // Serialize writes and pick up the most recent selection if it changed during I/O.
            loop {
                let mode = Theme::mode();
                let (light, dark) = choices();
                let save = save.clone();
                let failed = cx
                    .background_executor()
                    .spawn(async move { save(mode, light, dark) })
                    .await
                    .is_err();
                if Theme::mode() == mode && choices() == (light, dark) {
                    let _ = picker.update(cx, |picker, cx| {
                        picker.pending = None;
                        picker.failed = failed;
                        cx.notify();
                    });
                    break;
                }
            }
        }));
    }

    fn card(palette: &'static Palette, cx: &Context<Self>) -> Stateful<Div> {
        let theme = Theme::current();
        let selected = Theme::palette(palette.mode) == palette.id;
        list_action(column().id(palette.id))
            .debug_selector(|| format!("palette-{}", palette.id))
            .w(px(180.))
            .flex_none()
            .overflow_hidden()
            .rounded(theme.control_radius)
            .bg(theme.ground)
            .border_1()
            .border_color(if selected { theme.accent } else { theme.line })
            .child(preview::sample(palette))
            .child(
                row()
                    .h(px(32.))
                    .gap(px(8.))
                    .px(px(10.))
                    .border_t_1()
                    .border_color(theme.line)
                    .text_color(theme.strong)
                    .text_size(px(12.))
                    .child(div().flex_1().min_w_0().truncate().child(palette.name))
                    .when(selected, |label| {
                        label.child(icon("check", 13., theme.accent))
                    }),
            )
            .tooltip(tooltip(palette.name))
            .on_click(cx.listener(move |this, _, _, cx| this.choose(palette, cx)))
    }
}

impl Render for Picker {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();
        let groups = [
            (
                "light",
                tt("settings.palette.light"),
                tt("settings.palette.lightHint"),
            ),
            (
                "dark",
                tt("settings.palette.dark"),
                tt("settings.palette.darkHint"),
            ),
        ];
        column()
            .min_w_0()
            .flex_none()
            .gap(px(20.))
            .when(self.failed, |body| {
                body.child(pane::retry(
                    tt("settings.palette.saveError"),
                    cx.listener(|this, _, _, cx| this.persist(cx)),
                ))
            })
            .children(groups.map(|(mode, label, hint)| {
                let palettes = PALETTES.iter().filter(|palette| palette.mode == mode);
                let scroll =
                    window.use_keyed_state(mode, cx, |window, cx: &mut Context<ScrollHandle>| {
                        let selected = Theme::palette(mode);
                        if let Some(index) =
                            palettes.clone().position(|palette| palette.id == selected)
                        {
                            // GPUI resolves the scroll axis and viewport during the first prepaint.
                            cx.defer_in(window, move |handle, _, cx| {
                                handle.scroll_to_item(index);
                                cx.notify();
                            });
                        }
                        ScrollHandle::new()
                    });
                column()
                    .min_w_0()
                    .gap(px(8.))
                    .child(
                        row()
                            .gap(px(8.))
                            .text_color(theme.strong)
                            .child(label)
                            .when(mode == Theme::kind(), |header| {
                                header.child(
                                    div()
                                        .text_size(px(12.))
                                        .text_color(theme.muted)
                                        .child(tt("settings.palette.active")),
                                )
                            }),
                    )
                    .child(div().text_size(px(12.)).text_color(theme.muted).child(hint))
                    .child(
                        row()
                            .id(mode)
                            .debug_selector(move || format!("palette-strip-{mode}"))
                            .min_w_0()
                            .flex_none()
                            .overflow_x_scroll()
                            .track_scroll(scroll.read(cx))
                            .gap(px(10.))
                            .pb(px(8.))
                            .children(palettes.map(|palette| Self::card(palette, cx))),
                    )
            }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::TestAppContext;
    use std::sync::Mutex;

    #[gpui::test]
    fn both_palette_slots_persist_without_changing_mode(cx: &mut TestAppContext) {
        static WRITTEN: Mutex<Option<(String, String)>> = Mutex::new(None);
        let previous = choices();
        let mode = Theme::mode();
        cx.update(|cx| {
            Shell::install_palettes(
                "macos-light",
                "macos-dark",
                |light, dark| {
                    *WRITTEN.lock().unwrap() = Some((light.into(), dark.into()));
                    Ok(())
                },
                cx,
            );
        });
        let picker = cx.update(|cx| picker(cx).unwrap());
        picker.update(cx, |picker, cx| {
            for id in ["cloudy-morning-dark", "colorblind-red-green-light"] {
                let palette = PALETTES.iter().find(|item| item.id == id).unwrap();
                picker.choose(palette, cx);
            }
        });
        drop(picker);
        cx.run_until_parked();
        assert_eq!(Theme::mode(), mode);
        assert_eq!(
            choices(),
            ("colorblind-red-green-light", "cloudy-morning-dark")
        );
        let saved = WRITTEN.lock().unwrap().take().unwrap();
        assert_eq!((saved.0.as_str(), saved.1.as_str()), choices());
        cx.update(|cx| {
            Theme::set_palette("light", previous.0, cx);
            Theme::set_palette("dark", previous.1, cx);
        });
    }
}
