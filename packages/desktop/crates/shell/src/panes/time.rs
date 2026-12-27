//! Shared library timestamps for artifacts and knowledge sources.
use chrono::{DateTime, Utc};
use harness_locales::{format_tt, tt};

pub(super) fn time_ago(timestamp: &str) -> String {
    DateTime::parse_from_rfc3339(timestamp)
        .map(|time| match (Utc::now() - time.to_utc()).num_seconds() {
            ..60 => tt("common.time.justNow").to_owned(),
            seconds @ 60..3600 => format_tt("common.time.minutesAgo", &[&(seconds / 60)]),
            seconds @ 3600..86400 => format_tt("common.time.hoursAgo", &[&(seconds / 3600)]),
            86400..172800 => tt("common.time.yesterday").to_owned(),
            seconds @ 172800..2592000 => format_tt("common.time.daysAgo", &[&(seconds / 86400)]),
            _ => time.date_naive().to_string(),
        })
        .unwrap_or_default()
}
