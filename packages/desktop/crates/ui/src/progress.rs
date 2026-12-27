use super::{Theme, row};
use gpui::{Div, div, prelude::*, px, relative};

/// Resolve a bounded percentage from stream counters. An unknown total has no ratio.
pub fn download_percent(completed: i64, total: i64) -> Option<u8> {
    (total > 0).then(|| (100. * completed.clamp(0, total) as f64 / total as f64).round() as u8)
}

/// Draw a download track with a numeric value for compact and expanded panes.
pub fn download_progress(percent: u8) -> Div {
    let theme = Theme::current();

    let percent = percent.min(100);
    row()
        .min_w(px(64.))
        .w(px(220.))
        .max_w_full()
        .gap(px(8.))
        .text_size(px(11.5))
        .text_color(theme.muted)
        .child(
            div().flex_1().min_w_0().h(px(6.)).bg(theme.raised).child(
                div()
                    .h_full()
                    .w(relative(f32::from(percent) / 100.))
                    .bg(theme.accent),
            ),
        )
        .child(format!("{percent}%"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stream_counters_support_unknown_and_extreme_totals() {
        assert_eq!(download_percent(4, 0), None);
        assert_eq!(download_percent(-1, 2), Some(0));
        assert_eq!(download_percent(2, 3), Some(67));
        assert_eq!(download_percent(i64::MAX, i64::MAX), Some(100));
        assert_eq!(download_percent(22, 11), Some(100));
    }
}
