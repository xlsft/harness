//! Distinguish a user's saved defaults from the restrictions enforced on this device.

use super::Settings;
use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, column, icon_button, pane};
use harness_wire::harness::agent::v1::{GetSandboxStatusRequest, GetSandboxStatusResponse};

fn availability(status: &GetSandboxStatusResponse) -> Option<String> {
    if status.supported {
        return (!status.reason.is_empty()).then(|| status.reason.clone());
    }
    if status.required_by_policy {
        return Some(
            tt("Your administrator requires the sandbox, so commands are refused here.").into(),
        );
    }
    let reason = if status.reason.is_empty() {
        &status.platform
    } else {
        &status.reason
    };
    Some(format_tt(
        "Not available on this machine: {0}. Commands run with your full rights.",
        &[reason],
    ))
}

fn list(values: &[String]) -> String {
    if values.is_empty() {
        tt("None").into()
    } else {
        values.join("\n")
    }
}

impl Settings {
    pub(super) fn load_sandbox(&mut self, cx: &mut Context<Self>) {
        if self.sandbox.loading() {
            return;
        }
        self.load_preferences(None, cx);
        let service = self.ctx.service.clone();
        self.sandbox.load(cx, |this| &mut this.sandbox, async move {
            service.get_sandbox_status(GetSandboxStatusRequest {}).await
        });
    }

    pub(super) fn sandbox_options(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        if self.sandbox.loading() || self.preferences.loading() {
            return pane::loading(theme);
        }
        if let Some(error) = self.sandbox.error().or_else(|| self.preferences.error()) {
            return pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load_sandbox(cx)),
            );
        }
        let Some(status) = self.sandbox.data() else {
            return pane::retry(
                tt("Could not load device settings."),
                theme,
                cx.listener(|this, _, _, cx| this.load_sandbox(cx)),
            );
        };
        let body = column()
            .min_w_0()
            .flex_none()
            .gap(px(8.))
            .child(
                pane::section(tt("Sandbox"), theme)
                    .child(div().flex_1().child(status.platform.clone()))
                    .child(
                        icon_button("refresh-sandbox", "refresh", tt("Refresh"), theme)
                            .on_click(cx.listener(|this, _, _, cx| this.load_sandbox(cx))),
                    ),
            )
            .when_some(availability(status), |body, message| {
                body.child(div().text_color(theme.warn).child(message))
            })
            .child(
                div()
                    .text_color(theme.muted)
                    .child(tt("Sandbox settings are read-only in this build.")),
            );
        let Some(prefs) = self
            .preferences
            .data()
            .and_then(|prefs| prefs.sandbox.as_ref())
        else {
            return body.child(pane::empty("box", tt("Sandbox"), tt("None"), theme));
        };
        let state = |label, enabled| {
            pane::setting(
                label,
                div().child(if enabled { tt("On") } else { tt("Off") }),
                theme,
            )
        };
        body.child(state(
            tt("Run commands in the sandbox"),
            status.required_by_policy || prefs.enabled,
        ))
        .when(status.required_by_policy, |body| {
            body.child(tt("Required by your administrator."))
        })
        .child(pane::field(
            tt("More write paths"),
            div().child(list(&prefs.allowed_write_paths)),
            theme,
        ))
        .child(pane::field(
            tt("More allowed hosts"),
            div().child(list(&prefs.allowed_hosts)),
            theme,
        ))
        .child(pane::field(
            tt("Always allowed"),
            div().child(list(&status.builtin_hosts)),
            theme,
        ))
        .child(state(tt("Allow localhost"), prefs.allow_localhost))
        .child(state(
            tt("Skip prompts for sandboxed commands"),
            prefs.auto_allow_bash,
        ))
        .child(state(
            tt("Run outside the sandbox without a special prompt"),
            !status.outside_refused_by_policy && prefs.outside_without_prompt,
        ))
        .when(status.outside_refused_by_policy, |body| {
            body.child(tt(
                "Your administrator does not allow running outside the sandbox.",
            ))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unsupported_devices_do_not_claim_full_access_under_a_mandatory_policy() {
        let mut status = GetSandboxStatusResponse {
            platform: "test".into(),
            required_by_policy: true,
            ..Default::default()
        };
        assert_eq!(
            availability(&status).as_deref(),
            Some(tt(
                "Your administrator requires the sandbox, so commands are refused here."
            ))
        );
        status.required_by_policy = false;
        assert!(availability(&status).unwrap().contains("test"));
        status.supported = true;
        assert_eq!(availability(&status), None);
    }
}
