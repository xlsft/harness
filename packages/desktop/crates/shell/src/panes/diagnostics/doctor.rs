use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, pane, panel, row, spinner};
use harness_wire::harness::agent::v1::{DoctorCheck, DoctorStatus, RunDoctorRequest};

use super::Diagnostics;

fn problem(check: &DoctorCheck) -> bool {
    matches!(check.status(), DoctorStatus::Warn | DoctorStatus::Fail)
}

fn title(id: &str) -> &'static str {
    match id {
        "signin" => tt("diagnostics.check.signIn"),
        "server" => tt("common.label.server"),
        "version" => tt("diagnostics.check.versionSkew"),
        "version_policy" => tt("diagnostics.check.versionPolicy"),
        "keychain" => tt("diagnostics.check.keychain"),
        "sandbox" => tt("diagnostics.check.sandbox"),
        "mcp" => tt("diagnostics.check.mcpServers"),
        "disk" => tt("diagnostics.check.diskSpace"),
        "git" => tt("diagnostics.check.git"),
        "proxy" => tt("diagnostics.check.proxy"),
        _ => tt("diagnostics.health.title"),
    }
}

// Errors from external processes and account providers can contain credentials.
fn detail(check: &DoctorCheck) -> &str {
    match check.id.as_str() {
        "sandbox" | "version" | "version_policy" => &check.detail,
        "disk" | "git" if check.status() == DoctorStatus::Pass => &check.detail,
        "mcp" | "keychain" | "server" if !problem(check) => &check.detail,
        _ => "",
    }
}

fn check_card(check: &DoctorCheck, theme: Theme) -> Div {
    let (label, color) = match check.status() {
        DoctorStatus::Pass => (tt("diagnostics.health.pass"), theme.ok),
        DoctorStatus::Warn => (tt("diagnostics.health.warn"), theme.warn),
        DoctorStatus::Fail => (tt("diagnostics.health.fail"), theme.bad),
        DoctorStatus::Skip => (tt("common.status.skipped"), theme.muted),
        DoctorStatus::Unspecified => (tt("common.status.unknown"), theme.muted),
    };
    let description = detail(check);
    let hint = problem(check)
        && !check.hint.is_empty()
        && matches!(
            check.id.as_str(),
            "sandbox"
                | "version"
                | "version_policy"
                | "mcp"
                | "git"
                | "disk"
                | "server"
                | "keychain"
        );
    panel(theme)
        .px(px(16.))
        .py(px(4.))
        .gap(px(3.))
        .child(pane::setting(
            title(&check.id),
            div().text_size(px(12.)).text_color(color).child(label),
            theme,
        ))
        .when(!description.is_empty(), |view| {
            view.child(div().text_color(theme.muted).child(description.to_owned()))
        })
        .when(hint, |view| view.child(check.hint.clone()))
}

impl Diagnostics {
    pub(super) fn run(&mut self, with_mcp: bool, cx: &mut Context<Self>) {
        if self.doctor.loading() {
            return;
        }
        self.with_mcp = with_mcp;
        let service = self.ctx.service.clone();
        self.doctor.load(cx, |this| &mut this.doctor, async move {
            service
                .run_doctor(RunDoctorRequest {
                    skip_mcp: !with_mcp,
                    folder: String::new(),
                })
                .await
        });
    }

    pub(super) fn health(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let report = self.doctor.data();
        let heading = if let Some(result) = report.filter(|r| !r.checks.is_empty()) {
            let count = result.checks.iter().filter(|item| problem(item)).count();
            let state = if count == 0 {
                tt("diagnostics.health.healthy").to_owned()
            } else {
                format_tt("diagnostics.health.issueCount", &[&count])
            };
            format!("{} · {state}", tt("diagnostics.health.title"))
        } else {
            tt("diagnostics.health.title").to_owned()
        };
        let action = if self.with_mcp {
            tt("diagnostics.health.retry")
        } else {
            tt("diagnostics.health.startMcpServers")
        };
        let view = column()
            .flex_none()
            .gap(px(8.))
            .child(pane::section(heading, theme))
            .child(tt("diagnostics.health.description"))
            .child(
                row()
                    .gap(px(8.))
                    .child(
                        button("doctor", action, theme)
                            .disabled(self.doctor.loading())
                            .on_click(cx.listener(|this, _, _, cx| this.run(true, cx))),
                    )
                    .when(self.doctor.loading(), |view| {
                        view.child(spinner("checking", 14., theme.muted))
                    }),
            );
        if self.doctor.error().is_some() {
            return view.child(pane::retry(
                tt("diagnostics.health.runFailed"),
                theme,
                cx.listener(|this, _, _, cx| this.run(this.with_mcp, cx)),
            ));
        }
        let Some(result) = report else { return view };
        if result.checks.is_empty() {
            return view.child(tt("diagnostics.health.empty"));
        }
        view.child(column().children(result.checks.iter().map(|check| check_card(check, theme))))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_failures_and_warnings_need_attention() {
        for state in [
            DoctorStatus::Pass,
            DoctorStatus::Warn,
            DoctorStatus::Fail,
            DoctorStatus::Skip,
            DoctorStatus::Unspecified,
        ] {
            let check = DoctorCheck {
                status: state.into(),
                ..Default::default()
            };
            assert_eq!(
                problem(&check),
                matches!(state, DoctorStatus::Warn | DoctorStatus::Fail)
            );
        }
    }

    #[test]
    fn credentials_and_process_errors_are_never_rendered_as_status_text() {
        for id in ["signin", "proxy", "server", "mcp", "keychain", "unknown"] {
            let check = DoctorCheck {
                id: id.into(),
                status: DoctorStatus::Fail.into(),
                detail: "private".into(),
                ..Default::default()
            };
            assert_eq!(detail(&check), "");
        }
    }
}
