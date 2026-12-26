use chrono::{DateTime, Local, NaiveDateTime, NaiveTime, TimeZone};
use harness_locales::{format_tt, tt};
use harness_wire::harness::agent::v1::{ScheduleTrigger, ScheduleTriggerKind};

pub(super) const WEEKDAYS: &str = "0 9 * * 1-5";
pub(super) const TRIAGE: &str = "0 10 * * 1-5";
pub(super) const LOCAL_TIME: &str = "%Y-%m-%dT%H:%M";

pub(super) fn when(value: &str) -> String {
    let Ok(date) = DateTime::parse_from_rfc3339(value) else {
        return String::new();
    };
    let date = date.with_timezone(&Local);
    let format = if date.date_naive() == Local::now().date_naive() {
        "%H:%M"
    } else {
        "%b %-d, %H:%M"
    };
    date.format(format).to_string()
}

pub(super) fn trigger_text(t: &ScheduleTrigger) -> String {
    match t.kind() {
        ScheduleTriggerKind::Once => format_tt("scheduled.summary.once", &[&when(&t.at)]),
        ScheduleTriggerKind::Interval => interval(t.every_seconds),
        ScheduleTriggerKind::Cron if t.timezone.is_empty() => cron_text(&t.cron),
        ScheduleTriggerKind::Cron => format!("{} ({})", cron_text(&t.cron), t.timezone),
        ScheduleTriggerKind::FileChanged => {
            format_tt("scheduled.summary.fileChange", &[&t.paths.join(", ")])
        }
        ScheduleTriggerKind::Webhook => tt("scheduled.trigger.webhook").into(),
        ScheduleTriggerKind::Unspecified => tt("scheduled.trigger.none").into(),
    }
}

fn interval(seconds: i64) -> String {
    match seconds {
        86400 => tt("scheduled.interval.daily").into(),
        3600 => tt("scheduled.interval.hourly").into(),
        60 => tt("scheduled.interval.minutely").into(),
        n if n % 86400 == 0 => format_tt("scheduled.interval.days", &[&(n / 86400)]),
        n if n % 3600 == 0 => format_tt("scheduled.interval.hours", &[&(n / 3600)]),
        n if n % 60 == 0 => format_tt("scheduled.interval.minutes", &[&(n / 60)]),
        n => format_tt("scheduled.interval.seconds", &[&n]),
    }
}

pub(super) fn day_name(day: u8) -> &'static str {
    match day {
        1 => tt("calendar.weekday.monday"),
        2 => tt("calendar.weekday.tuesday"),
        3 => tt("calendar.weekday.wednesday"),
        4 => tt("calendar.weekday.thursday"),
        5 => tt("calendar.weekday.friday"),
        6 => tt("calendar.weekday.saturday"),
        _ => tt("calendar.weekday.sunday"),
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Frequency {
    Hourly,
    Daily,
    Weekdays,
    Weekly,
    Custom,
}

impl Frequency {
    pub(super) fn label(self) -> &'static str {
        match self {
            Self::Hourly => tt("scheduled.preset.hourly"),
            Self::Daily => tt("scheduled.preset.daily"),
            Self::Weekdays => tt("scheduled.preset.weekdays"),
            Self::Weekly => tt("scheduled.preset.weekly"),
            Self::Custom => tt("scheduled.preset.customCron"),
        }
    }
    pub(super) fn parse(cron: &str) -> Option<(Self, String, u8)> {
        let fields = cron.split_whitespace().collect::<Vec<_>>();
        let [minute, hour, "*", "*", day] = fields.as_slice() else {
            return None;
        };
        let number = |text: &str, max: u8| {
            text.parse::<u8>().ok().filter(|n| {
                *n <= max && text.len() <= 2 && text.bytes().all(|x| x.is_ascii_digit())
            })
        };
        let minute = number(minute, 59)?;
        if *hour == "*" && *day == "*" {
            return Some((Self::Hourly, format!("00:{minute:02}"), 1));
        }
        let hour = number(hour, 23)?;
        let (frequency, weekday) = match *day {
            "*" => (Self::Daily, 1),
            "1-5" => (Self::Weekdays, 1),
            _ => (Self::Weekly, number(day, 7)? % 7),
        };
        Some((frequency, format!("{hour:02}:{minute:02}"), weekday))
    }

    pub(super) fn cron(self, time: &str, minute: &str, day: u8, custom: &str) -> Option<String> {
        if self == Self::Custom {
            return (!custom.trim().is_empty()).then(|| custom.trim().to_owned());
        }
        if self == Self::Hourly {
            let minute = minute.trim().parse::<u8>().ok().filter(|n| *n < 60)?;
            return Some(format!("{minute} * * * *"));
        }
        let time = NaiveTime::parse_from_str(time.trim(), "%H:%M").ok()?;
        let day = match self {
            Self::Weekdays => "1-5".to_owned(),
            Self::Weekly => day.to_string(),
            _ => "*".to_owned(),
        };
        Some(format!("{} * * {day}", time.format("%-M %-H")))
    }
}

pub(super) fn cron_text(cron: &str) -> String {
    match Frequency::parse(cron) {
        Some((Frequency::Hourly, time, _)) => format_tt("scheduled.summary.hourly", &[&&time[3..]]),
        Some((Frequency::Daily, time, _)) => format_tt("scheduled.summary.daily", &[&time]),
        Some((Frequency::Weekdays, time, _)) => format_tt("scheduled.summary.weekdays", &[&time]),
        Some((Frequency::Weekly, time, day)) => {
            format_tt("scheduled.summary.weekly", &[&day_name(day), &time])
        }
        _ => format_tt("scheduled.summary.cron", &[&cron.trim()]),
    }
}

pub(super) fn once(text: &str) -> Option<String> {
    let local = NaiveDateTime::parse_from_str(&text.trim().replace(' ', "T"), LOCAL_TIME).ok()?;
    Local
        .from_local_datetime(&local)
        .single()
        .map(|t| t.to_rfc3339())
}

pub(super) fn seconds(minutes: &str) -> Option<i64> {
    let value = (minutes.trim().parse::<f64>().ok()? * 60.).round();
    (60.0..i64::MAX as f64)
        .contains(&value)
        .then_some(value as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn common_cron_shapes_round_trip_and_custom_stays_intact() {
        for cron in [WEEKDAYS, TRIAGE, "15 * * * *", "59 23 * * 6", "0 0 * * *"] {
            let (frequency, time, day) = Frequency::parse(cron).unwrap();
            assert_eq!(
                frequency.cron(&time, &time[3..], day, "").as_deref(),
                Some(cron)
            );
        }
        let custom = "*/15 * 1,3 * *";
        assert!(Frequency::parse(custom).is_none());
        assert_eq!(
            Frequency::Custom.cron("", "", 1, custom).as_deref(),
            Some(custom)
        );
        assert_eq!(cron_text("0 9 * * 7"), "Every Sunday at 09:00");
        assert!(Frequency::parse("60 25 * * 9").is_none());
    }

    #[test]
    fn trigger_labels_keep_timezones_and_calendar_units() {
        let cron = ScheduleTrigger {
            kind: ScheduleTriggerKind::Cron as i32,
            cron: WEEKDAYS.into(),
            timezone: "Europe/Paris".into(),
            ..Default::default()
        };
        assert_eq!(trigger_text(&cron), "Weekdays at 09:00 (Europe/Paris)");
        assert_eq!(interval(2 * 86400), "Every 2 days");
        assert_eq!(interval(60), "Every minute");
        assert_eq!(interval(90), "Every 90 seconds");
    }

    #[test]
    fn invalid_inputs_do_not_turn_into_another_schedule() {
        for input in ["0", "-2", "NaN", "inf", "0.1", ""] {
            assert!(seconds(input).is_none());
        }
        assert_eq!(seconds("1.5"), Some(90));
        assert!(once("2030-02-31T12:00").is_none());
        assert!(Frequency::Daily.cron("25:00", "", 1, "").is_none());
    }
}
