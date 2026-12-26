//! Compact durations shared by task lists and transcript rows.

use harness_locales::format_tt;

/// Format seconds with the caller's precision and the active locale's unit.
pub fn seconds(value: impl std::fmt::Display) -> String {
    format_tt("common.duration.secondsShort", &[&value])
}

/// Format whole minutes with the active locale's unit.
pub fn minutes(value: u64) -> String {
    format_tt("common.duration.minutesShort", &[&value])
}

/// Round milliseconds to the nearest second and show at most two units.
pub fn elapsed(ms: u64) -> String {
    let rounded = ms.saturating_add(500) / 1000;
    if rounded < 60 {
        return seconds(rounded);
    }
    if rounded < 3600 {
        return format!(
            "{} {}",
            minutes(rounded / 60),
            seconds(format_args!("{:02}", rounded % 60))
        );
    }
    format!(
        "{} {}",
        format_tt("common.duration.hoursShort", &[&(rounded / 3600)]),
        minutes(rounded / 60 % 60)
    )
}
