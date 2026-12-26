use chrono::{DateTime, Local};
use gpui::{Context, Div, Rgba, div, prelude::*, px, relative, rgb};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, column, row};
use harness_wire::harness::llm::v1::{UsageBucket, UsageBucketPoint, UsageReport, UsageTotals};
use harness_workspace::tokens;

use super::{
    Usage,
    report::{cost, label, money, priced, tile},
};

const COLORS: [u32; 5] = [0x2b7fff, 0xf54900, 0x8e51ff, 0x0092b8, 0xf6339a];
const LIMIT: usize = COLORS.len();
const HEIGHT: f32 = 180.;

#[derive(Default)]
pub(super) struct Chart {
    pub(super) cost: bool,
    slots: [Option<String>; LIMIT],
    order: Vec<usize>,
    hover: Option<usize>,
}

fn axis_top(peak: f64) -> f64 {
    if peak <= 0. || !peak.is_finite() {
        return 1.;
    }
    let scale = 10f64.powf(peak.log10().floor());
    [1., 2., 5., 10.]
        .into_iter()
        .map(|step| step * scale)
        .find(|step| *step >= peak)
        .unwrap_or(peak)
}

fn start(point: &UsageBucketPoint, hours: bool) -> String {
    DateTime::parse_from_rfc3339(&point.start)
        .map(|time| {
            time.with_timezone(&Local)
                .format(if hours { "%H:%M" } else { "%d %b" })
                .to_string()
        })
        .unwrap_or_else(|_| point.start.clone())
}

impl Chart {
    pub(super) fn update(&mut self, report: &UsageReport) {
        self.hover = None;
        self.cost &= priced(report);
        self.order.clear();
        let top = &report.models[..report.models.len().min(LIMIT)];
        for model in top {
            let Some(slot) = self
                .slots
                .iter()
                .position(|key| key.as_ref() == Some(&model.key))
                .or_else(|| self.slots.iter().position(Option::is_none))
                .or_else(|| {
                    self.slots
                        .iter()
                        .position(|key| !top.iter().any(|m| Some(&m.key) == key.as_ref()))
                })
            else {
                continue;
            };
            self.slots[slot] = Some(model.key.clone());
            self.order.push(slot);
        }
    }

    pub(super) fn color(&self, index: usize) -> Rgba {
        let theme = Theme::current();

        self.order
            .get(index)
            .map_or(theme.dimmed, |slot| rgb(COLORS[*slot]))
    }

    fn value(&self, t: Option<UsageTotals>) -> f64 {
        let t = t.unwrap_or_default();
        if self.cost {
            t.cost_usd
        } else {
            t.total_tokens as f64
        }
    }

    fn axis(&self, value: f64) -> String {
        if self.cost {
            money(value)
        } else {
            tokens(value as i64)
        }
    }

    fn parts(&self, bucket: &UsageBucketPoint) -> [f64; LIMIT + 1] {
        let mut values = [0.; LIMIT + 1];
        for model in &bucket.models {
            let index = self
                .order
                .iter()
                .position(|slot| self.slots[*slot].as_ref() == Some(&model.model_key))
                .unwrap_or(LIMIT);
            values[index] += self.value(model.totals);
        }
        values
    }

    pub(super) fn render(&self, report: &UsageReport, cx: &Context<Usage>) -> Div {
        let theme = Theme::current();

        let hours = report.bucket() == UsageBucket::Hour;
        let buckets = &report.buckets;
        let max = axis_top(
            buckets
                .iter()
                .map(|bucket| self.value(bucket.totals))
                .fold(0., f64::max),
        );
        let series = |index: usize| {
            let title = report
                .models
                .get(index)
                .filter(|_| index < LIMIT)
                .map_or(tt("settings.usage.other"), |m| m.display_name.as_str());
            label(self.color(index), title)
        };
        let mut chart = tile()
            .relative()
            .p(px(16.))
            .text_size(px(11.5))
            .text_color(theme.muted)
            .child(
                row()
                    .flex_wrap()
                    .gap(px(12.))
                    .children((0..report.models.len().min(LIMIT + 1)).map(series)),
            );
        if buckets.is_empty() || report.totals.is_none_or(|t| t.requests == 0) {
            return chart.child(
                row()
                    .h(px(HEIGHT))
                    .justify_center()
                    .child(tt("settings.usage.empty")),
            );
        }
        let bars = buckets.iter().enumerate().map(|(index, bucket)| {
            column()
                .id(("bucket", index))
                .min_w_0()
                .flex_1()
                .h_full()
                .px(px(1.))
                .justify_end()
                .hover(|bar| bar.bg(theme.hover))
                .on_hover(cx.listener(move |this, active: &bool, _, cx| {
                    if *active {
                        this.chart.hover = Some(index);
                    } else if this.chart.hover == Some(index) {
                        this.chart.hover = None;
                    }
                    cx.notify();
                }))
                .children(
                    self.parts(bucket)
                        .into_iter()
                        .enumerate()
                        .rev()
                        .filter(|(_, value)| *value > 0.)
                        .map(|(index, value)| {
                            div()
                                .min_h(px(1.))
                                .h(relative((value / max) as f32))
                                .bg(self.color(index))
                                .border_b_1()
                                .border_color(theme.surface)
                        }),
                )
        });
        let last = buckets.len() - 1;
        chart = chart
            .child(
                row()
                    .relative()
                    .h(px(HEIGHT))
                    .pl(px(48.))
                    .children([1., 0.5, 0.].map(|factor| {
                        row()
                            .absolute()
                            .left_0()
                            .right_0()
                            .top(px(HEIGHT * (1. - factor as f32) - 8.))
                            .h(px(16.))
                            .child(
                                div()
                                    .w(px(48.))
                                    .text_size(px(10.5))
                                    .child(self.axis(max * factor)),
                            )
                            .child(div().flex_1().h(px(1.)).bg(theme.line))
                    }))
                    .children(bars),
            )
            .child(
                row()
                    .pl(px(48.))
                    .justify_between()
                    .text_size(px(10.5))
                    .children([0, last / 2, last].map(|index| start(&buckets[index], hours))),
            );
        if let Some(bucket) = self.hover.and_then(|index| buckets.get(index)) {
            let t = bucket.totals.unwrap_or_default();
            chart = chart.child(
                column()
                    .absolute()
                    .top(px(12.))
                    .right(px(12.))
                    .min_w(px(180.))
                    .p(px(8.))
                    .bg(theme.hover)
                    .border_1()
                    .border_color(theme.line_strong)
                    .child(start(bucket, hours))
                    .children(
                        self.parts(bucket)
                            .into_iter()
                            .enumerate()
                            .filter(|(_, value)| *value > 0.)
                            .map(|(index, value)| {
                                row()
                                    .justify_between()
                                    .gap(px(8.))
                                    .child(series(index))
                                    .child(self.axis(value))
                            }),
                    )
                    .child(
                        row()
                            .justify_between()
                            .border_t_1()
                            .border_color(theme.line)
                            .child(format_tt("settings.usage.count", &[&t.requests]))
                            .child(if self.cost {
                                cost(t)
                            } else {
                                tokens(t.total_tokens)
                            }),
                    ),
            );
        }
        chart
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::llm::v1::{UsageBucketModel, UsageModel};
    #[test]
    fn axis_rounds_up_and_palette_survives_reordering() {
        assert_eq!(axis_top(0.), 1.);
        assert_eq!(axis_top(131.), 200.);
        assert_eq!(axis_top(0.42), 0.5);
        let mut chart = Chart::default();
        let mut report = UsageReport {
            models: (0..7)
                .map(|i| UsageModel {
                    key: i.to_string(),
                    ..Default::default()
                })
                .collect(),
            ..Default::default()
        };
        chart.update(&report);
        let first = chart.color(0);
        report.models.swap(0, 4);
        chart.update(&report);
        assert_eq!(chart.color(4), first);
        let bucket = UsageBucketPoint {
            models: report
                .models
                .iter()
                .map(|m| UsageBucketModel {
                    model_key: m.key.clone(),
                    totals: Some(UsageTotals {
                        total_tokens: 1,
                        ..Default::default()
                    }),
                })
                .collect(),
            ..Default::default()
        };
        assert_eq!(chart.parts(&bucket), [1., 1., 1., 1., 1., 2.]);
    }
}
