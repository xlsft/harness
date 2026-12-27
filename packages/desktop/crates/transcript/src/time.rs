use chrono::{DateTime, Local, Utc};
use gpui::{Div, div, prelude::*};
use harness_locales::{format_tt, tt};
use harness_ui::tooltip;

fn relative(then: DateTime<Utc>, now: DateTime<Utc>) -> String {
    let minutes = (now - then).num_minutes();
    match minutes {
        ..1 => tt("common.time.justNow").into(),
        1 => tt("transcript.time.minuteAgo").into(),
        2..60 => format_tt("transcript.time.minutesAgo", &[&minutes]),
        60..120 => tt("transcript.time.hourAgo").into(),
        120..1440 => format_tt("transcript.time.hoursAgo", &[&(minutes / 60)]),
        1440..2880 => tt("common.time.yesterday").into(),
        2880..10080 => format_tt("common.time.daysAgo", &[&(minutes / 1440)]),
        _ => then.with_timezone(&Local).format("%Y-%m-%d").to_string(),
    }
}

pub(super) fn timestamp(index: usize, source: &str) -> Div {
    let Ok(timestamp) = source.parse::<DateTime<Utc>>() else {
        return div();
    };
    let local = timestamp.with_timezone(&Local);
    div().child(
        div()
            .id(("timestamp", index))
            .tooltip(tooltip(local.format("%Y-%m-%d %H:%M:%S %Z").to_string()))
            .child(relative(timestamp, Utc::now())),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeDelta;

    #[test]
    fn relative_age_respects_legacy_boundaries_and_clock_skew() {
        let now = "2026-11-03T12:00:00Z".parse().unwrap();
        for (minutes, label) in [
            (-2, "just now"),
            (0, "just now"),
            (1, "1 minute ago"),
            (59, "59 minutes ago"),
            (60, "1 hour ago"),
            (120, "2 hours ago"),
            (1440, "yesterday"),
            (2880, "2 days ago"),
        ] {
            assert_eq!(relative(now - TimeDelta::minutes(minutes), now), label);
        }
    }
}
