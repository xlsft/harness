//! Local client health and explicit diagnostic exports.

mod doctor;
mod report;

use gpui::{AnyView, App, Context, Div, Render, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, column, icon, list_action, pane, panel, row, wordmark};
use harness_wire::harness::agent::v1::{GetDiagnosticsResponse, RunDoctorResponse};

use super::{PaneContext, resource::Resource};

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let mut view = Diagnostics {
            ctx,
            doctor: Resource::default(),
            report: Resource::default(),
            with_mcp: false,
            copied: false,
        };
        view.run(false, cx);
        view
    })
    .into()
}

struct Diagnostics {
    ctx: PaneContext,
    doctor: Resource<RunDoctorResponse>,
    report: Resource<GetDiagnosticsResponse>,
    with_mcp: bool,
    copied: bool,
}

impl Diagnostics {
    fn about(&self, theme: Theme, cx: &App) -> Div {
        let profile = self.ctx.profile(cx);
        let client = profile
            .as_ref()
            .map(|p| p.client_version.as_str())
            .filter(|s| !s.is_empty())
            .or_else(|| self.doctor.data().map(|r| r.client_version.as_str()));
        let server = profile.as_ref().map(|p| p.server_version.as_str());
        let models = profile
            .as_ref()
            .map(|p| p.models.len().max(p.model_ids.len()))
            .unwrap_or_default();
        let facts = [
            (
                tt("diagnostics.version.app"),
                format!(
                    "{} {}",
                    tt("diagnostics.version.desktop"),
                    env!("CARGO_PKG_VERSION")
                ),
            ),
            (
                tt("diagnostics.version.client"),
                client.unwrap_or_default().to_owned(),
            ),
            (
                tt("common.label.server"),
                server.unwrap_or_default().to_owned(),
            ),
            (
                tt("models.catalog.title"),
                if models == 0 {
                    String::new()
                } else {
                    format_tt("diagnostics.version.updateAvailable", &[&models])
                },
            ),
        ];
        column()
            .gap(px(8.))
            .flex_none()
            .child(
                panel(theme)
                    .px(px(24.))
                    .py(px(28.))
                    .gap(px(12.))
                    .child(wordmark(170., theme.strong))
                    .child(
                        div()
                            .text_size(px(17.))
                            .text_color(theme.strong)
                            .child(tt("about.tagline")),
                    )
                    .child(tt("about.description")),
            )
            .child(
                row()
                    .flex_wrap()
                    .gap(px(8.))
                    .children(facts.map(|(label, value)| {
                        panel(theme)
                            .flex_1()
                            .min_w(px(130.))
                            .px(px(16.))
                            .py(px(12.))
                            .gap(px(4.))
                            .child(
                                div()
                                    .text_size(px(11.))
                                    .text_color(theme.muted)
                                    .child(label),
                            )
                            .child(div().truncate().text_color(theme.strong).child(
                                if value.is_empty() {
                                    "—".into()
                                } else {
                                    value
                                },
                            ))
                    })),
            )
    }
}

fn links(theme: Theme) -> Div {
    let items = [
        (
            "globe",
            tt("about.links.website"),
            "https://harness.xlsft.com",
        ),
        (
            "code",
            tt("about.links.source"),
            "https://github.com/xlsft/harness",
        ),
        (
            "box",
            tt("about.links.selfHost"),
            "https://github.com/xlsft/harness/tree/main/deploy",
        ),
        (
            "flag",
            tt("about.links.reportIssue"),
            "https://github.com/xlsft/harness/issues",
        ),
    ];
    column()
        .flex_none()
        .child(pane::section(tt("about.links.title"), theme))
        .children(items.map(|(glyph, label, url)| {
            list_action(pane::item(glyph, theme), theme)
                .child(icon(glyph, 14., theme.muted))
                .child(div().flex_1().truncate().child(label))
                .child(icon("arrow-up-right", 13., theme.muted))
                .on_click(move |_, _, cx| cx.open_url(url))
        }))
}

impl Render for Diagnostics {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        pane::frame(theme).child(
            pane::body("diagnostics", theme)
                .gap(px(32.))
                .child(self.about(theme, cx))
                .child(self.troubleshooting(theme, cx))
                .child(self.health(theme, cx))
                .child(links(theme)),
        )
    }
}
