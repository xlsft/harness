use std::time::Duration;

use chrono::{Local, Timelike};
use gpui::{Context, Div, FontWeight, Task, Timer, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{RowFocus, SANS, Theme, column, folder_action, icon, row, tooltip};
use uuid::Uuid;

use super::{Shell, folder::Picker, panes::Pane, pet::pet};

// Match the 42rem container query on the session column.
const WIDE_GREETING: f32 = 672.;
const GREETING_TTL: Duration = Duration::from_secs(2 * 60 * 60);

struct Greeting {
    phrase: &'static str,
    _refresh: Task<()>,
}

fn greeting(day: u32, hour: u32, general: bool) -> &'static str {
    let pool: &[&str] = match hour {
        _ if general => &[
            tt("session.greeting.start"),
            tt("session.greeting.reflection"),
            tt("session.greeting.create"),
            tt("session.greeting.build"),
            tt("session.greeting.explore"),
            tt("session.greeting.idea"),
            tt("session.greeting.work"),
            tt("session.greeting.experiment"),
        ],
        5..12 => &[
            tt("session.greeting.morning.priority"),
            tt("session.greeting.morning.coffee"),
            tt("session.greeting.morning.agenda"),
            tt("session.greeting.morning.early"),
            tt("session.greeting.morning.create"),
            tt("session.greeting.morning.idea"),
        ],
        12..17 => &[
            tt("session.greeting.afternoon.next"),
            tt("session.greeting.afternoon.agenda"),
            tt("session.greeting.afternoon.project"),
            tt("session.greeting.afternoon.brainstorm"),
            tt("session.greeting.afternoon.finish"),
            tt("session.greeting.afternoon.progress"),
        ],
        17..23 => &[
            tt("session.greeting.evening.start"),
            tt("session.greeting.evening.build"),
            tt("session.greeting.evening.resume"),
            tt("session.greeting.evening.sideProject"),
            tt("session.greeting.evening.bedtime"),
            tt("session.greeting.evening.reflection"),
        ],
        _ => &[
            tt("session.greeting.night.nightOwl"),
            tt("session.greeting.night.idea"),
            tt("session.greeting.night.reflection"),
            tt("session.greeting.night.brainstorm"),
            tt("session.greeting.night.insomnia"),
            tt("session.greeting.night.planning"),
        ],
    };
    // Match the web client's 32-bit local calendar hash, including DST boundaries.
    let seed = (day ^ (day >> 16)).wrapping_mul(0x45d9f3b);
    pool[(seed >> 16) as usize % pool.len()]
}

fn choose_greeting() -> &'static str {
    let now = Local::now();
    greeting(
        now.date_naive().to_epoch_days() as u32,
        now.hour(),
        Uuid::new_v4().as_u128() & 1 == 1,
    )
}

impl Shell {
    pub(super) fn environment_picker(
        &self,
        variant: Picker,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        let card = matches!(variant, Picker::Card);
        let id = if card {
            "start-environment"
        } else {
            "composer-environment"
        };
        let (glyph, label) = match self.active_host.as_deref() {
            None => (
                "monitor",
                if card {
                    tt("remote.choose")
                } else {
                    tt("host.label.local")
                },
            ),
            Some(id) => (
                if id.starts_with("cloud:") {
                    "server"
                } else {
                    "terminal"
                },
                self.host_label.as_deref().unwrap_or(id),
            ),
        };
        let enabled = !self.busy() && !self.folder.picking();
        let hint = if enabled {
            tt("remote.title")
        } else {
            tt("common.status.busyRetry")
        };
        row()
            .id(id)
            .debug_selector(move || id.into())
            .tooltip(tooltip(hint))
            .min_w_0()
            .gap(px(5.))
            .when_else(
                card,
                |item| {
                    item.h(px(34.))
                        .px(px(12.))
                        .border_t_1()
                        .border_color(theme.line)
                },
                |item| {
                    item.h(px(24.)).max_w(px(180.)).rounded(px(5.)).child(icon(
                        glyph,
                        14.,
                        theme.muted,
                    ))
                },
            )
            .when(enabled, |item| {
                folder_action(item, theme, RowFocus::Item).on_click(cx.listener(
                    |this, _, window, cx| {
                        this.open_pane(Pane::Remote, window, cx);
                    },
                ))
            })
            .child(div().min_w_0().truncate().child(label.to_owned()))
            .when(card, |item| item.child(icon("down", 11., theme.muted)))
    }

    pub(super) fn start(&self, theme: Theme, window: &mut Window, cx: &mut Context<Self>) -> Div {
        let wide = self.session_width(window) >= px(WIDE_GREETING);
        let greeting = window.use_state(cx, |_, cx: &mut Context<Greeting>| Greeting {
            phrase: choose_greeting(),
            _refresh: cx.spawn(async |state, cx| {
                loop {
                    Timer::after(GREETING_TTL).await;
                    if state
                        .update(cx, |state, cx| {
                            state.phrase = choose_greeting();
                            cx.notify();
                        })
                        .is_err()
                    {
                        break;
                    }
                }
            }),
        });
        column()
            .flex_none()
            .w_full()
            .items_center()
            .font_family(SANS)
            .pt(px(16.))
            .child(
                div()
                    .debug_selector(|| "start-greeting".into())
                    .text_center()
                    .max_w_full()
                    .px(px(20.))
                    .text_size(px(if wide { 18. } else { 20. }))
                    .line_height(px(28.))
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.strong)
                    .when(wide, |label| label.opacity(0.5))
                    .mb(px(76.))
                    .child(greeting.read(cx).phrase),
            )
            .child(
                column()
                    .relative()
                    .w_full()
                    .max_w(px(440.))
                    .child(
                        pet(theme)
                            .debug_selector(|| "start-pet".into())
                            .absolute()
                            .right(px(27.))
                            .top(px(-50.)),
                    )
                    .child(
                        self.folder_options(theme, cx)
                            .when(!self.folder.path().is_empty(), |card| {
                                card.child(self.environment_picker(Picker::Card, theme, cx))
                            }),
                    ),
            )
            .children(self.link_notice(theme, cx))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn greetings_follow_local_periods_and_the_web_daily_index() {
        let day = chrono::NaiveDate::from_ymd_opt(2026, 12, 26)
            .unwrap()
            .to_epoch_days() as u32;
        assert_eq!(
            greeting(day, 5, false),
            tt("session.greeting.morning.agenda")
        );
        for (first, last) in [(5, 11), (12, 16), (17, 22), (23, 4)] {
            assert_eq!(greeting(day, first, false), greeting(day, last, false));
            assert_ne!(greeting(day, last, false), greeting(day, last + 1, false));
            assert_eq!(greeting(day, first, true), greeting(day, 0, true));
        }
    }
}
