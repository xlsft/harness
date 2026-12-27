use chrono::{DateTime, Local};
use harness_locales::{format_tt, tt};

pub(super) fn date(value: &str) -> String {
    DateTime::parse_from_rfc3339(value)
        .map(|time| time.with_timezone(&Local).format("%Y-%m-%d").to_string())
        .unwrap_or_else(|_| "—".into())
}

pub(super) fn activity(value: &str, usage: bool) -> String {
    let Ok(time) = DateTime::parse_from_rfc3339(value) else {
        return if usage {
            "—"
        } else {
            tt("account.devices.never")
        }
        .into();
    };
    let seconds = Local::now().signed_duration_since(time).num_seconds();
    match seconds {
        ..90 if !usage => tt("common.time.justNow").into(),
        ..3600 => format_tt("common.time.minutesAgo", &[&((seconds + 30) / 60).max(1)]),
        3600..86400 => format_tt("common.time.hoursAgo", &[&((seconds + 1800) / 3600)]),
        _ if usage || seconds < 2_592_000 => {
            format_tt("common.time.daysAgo", &[&((seconds + 43200) / 86400)])
        }
        _ => date(value),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn usage_and_profile_activity_keep_their_respective_cutoffs() {
        let now = Local::now();
        assert_eq!(activity("", true), "—");
        assert_eq!(activity("", false), tt("account.devices.never"));
        assert_eq!(
            activity(&now.to_rfc3339(), true),
            format_tt("common.time.minutesAgo", &[&1])
        );
        assert_eq!(
            activity(&now.to_rfc3339(), false),
            tt("common.time.justNow")
        );
        let old = (now - chrono::Duration::days(45)).to_rfc3339();
        assert_eq!(
            activity(&old, true),
            format_tt("common.time.daysAgo", &[&45])
        );
        assert_eq!(activity(&old, false), date(&old));
    }
}
