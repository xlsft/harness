use std::time::Duration;

use chrono::{Local, Timelike};
use gpui::{Context, Div, FontWeight, Task, Timer, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{SANS, Theme, column};
use uuid::Uuid;

use super::{Shell, pet::pet};

const GREETING_TTL: Duration = Duration::from_secs(2 * 60 * 60);

struct Greeting {
    phrase: &'static str,
    _refresh: Task<()>,
}

fn greeting(day: u32, hour: u32, general: bool) -> &'static str {
    let pool: &[&str] = match hour {
        _ if general => &[
            tt("Where should we begin?"),
            tt("What’s on your mind?"),
            tt("Let’s create something new."),
            tt("What would you like to build?"),
            tt("What should we explore?"),
            tt("Let’s bring an idea to life."),
            tt("What are we working on?"),
            tt("What would you like to try?"),
        ],
        5..12 => &[
            tt("Morning! What’s first?"),
            tt("Coffee ready? Let’s get started."),
            tt("Good morning! What’s on the agenda?"),
            tt("Early start? I’m in."),
            tt("What shall we make this morning?"),
            tt("Fresh morning, fresh idea?"),
        ],
        12..17 => &[
            tt("Afternoon! What’s next?"),
            tt("What’s on the afternoon agenda?"),
            tt("Got an afternoon project in mind?"),
            tt("Afternoon brainstorm? Let’s go."),
            tt("What should we finish before dinner?"),
            tt("How’s the day going so far?"),
        ],
        17..23 => &[
            tt("Evening sesh? Let’s do it!"),
            tt("What are we building tonight?"),
            tt("Evening! Where did we leave off?"),
            tt("Got a side project for tonight?"),
            tt("One last idea before bed?"),
            tt("What’s on your mind this evening?"),
        ],
        _ => &[
            tt("Night owl? Me too."),
            tt("Late-night idea? Let’s hear it."),
            tt("Still up? What’s on your mind?"),
            tt("Midnight brainstorm? I’m in."),
            tt("Can’t sleep? Let’s make something."),
            tt("Quiet night. Big plans?"),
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
    pub(super) fn start(&self, theme: Theme, window: &mut Window, cx: &mut Context<Self>) -> Div {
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
                    .text_size(px(18.))
                    .line_height(px(28.))
                    .font_weight(FontWeight::SEMIBOLD)
                    .text_color(theme.strong)
                    .opacity(0.5)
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
                    .child(self.folder_options(theme, cx)),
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
            tt("Good morning! What’s on the agenda?")
        );
        for (first, last) in [(5, 11), (12, 16), (17, 22), (23, 4)] {
            assert_eq!(greeting(day, first, false), greeting(day, last, false));
            assert_ne!(greeting(day, last, false), greeting(day, last + 1, false));
            assert_eq!(greeting(day, first, true), greeting(day, 0, true));
        }
    }
}
