//! Distinguish a user's saved defaults from the restrictions enforced on this device.

use super::Settings;
use gpui::{
    App, Context, Div, Entity, PromptButton, PromptLevel, Subscription, Window, div, prelude::*, px,
};
use harness_input::{Changed, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, icon_button, pane, row};
use harness_wire::harness::agent::v1::{
    GetSandboxStatusRequest, GetSandboxStatusResponse, SandboxPreferences,
    UpdateUserPreferencesRequest,
};

fn availability(status: &GetSandboxStatusResponse) -> Option<String> {
    if status.supported {
        return (!status.reason.is_empty()).then(|| status.reason.clone());
    }
    if status.required_by_policy {
        return Some(tt("settings.sandbox.unsupportedRequired").into());
    }
    let reason = if status.reason.is_empty() {
        &status.platform
    } else {
        &status.reason
    };
    Some(format_tt("settings.sandbox.unsupported", &[reason]))
}

pub(super) struct Form {
    paths: Entity<TextInput>,
    hosts: Entity<TextInput>,
    _watch: [Subscription; 2],
    confirming: bool,
}

impl Form {
    fn new(prefs: &SandboxPreferences, window: &mut Window, cx: &mut Context<Settings>) -> Self {
        let mut field = |lines: &[String]| {
            let input = cx.new(|cx| {
                let mut input = TextInput::new("", window, cx);
                input.set_value(lines.join("\n"), window, cx);
                input
            });
            let changed = cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify());
            (input, changed)
        };
        let (paths, a) = field(&prefs.allowed_write_paths);
        let (hosts, b) = field(&prefs.allowed_hosts);
        Self {
            paths,
            hosts,
            _watch: [a, b],
            confirming: false,
        }
    }

    fn lists(&self, current: &SandboxPreferences, cx: &App) -> SandboxPreferences {
        let mut draft = current.clone();
        draft.allowed_write_paths = lines(self.paths.read(cx).value());
        draft.allowed_hosts = lines(self.hosts.read(cx).value());
        draft
    }
}

fn lines(text: &str) -> Vec<String> {
    text.lines()
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .map(str::to_owned)
        .collect()
}

fn update(
    current: &SandboxPreferences,
    draft: SandboxPreferences,
    status: &GetSandboxStatusResponse,
) -> Option<UpdateUserPreferencesRequest> {
    if !status.supported
        || current == &draft
        || status.required_by_policy && current.enabled != draft.enabled
        || status.outside_refused_by_policy
            && current.outside_without_prompt != draft.outside_without_prompt
    {
        return None;
    }
    Some(UpdateUserPreferencesRequest {
        sandbox: Some(draft),
        ..Default::default()
    })
}

impl Settings {
    pub(super) fn load_sandbox(&mut self, cx: &mut Context<Self>) {
        if self.sandbox.loading() {
            return;
        }
        self.sandbox_form = None;
        self.load_preferences(None, cx);
        let service = self.ctx.service.clone();
        self.sandbox.load(cx, |this| &mut this.sandbox, async move {
            service.get_sandbox_status(GetSandboxStatusRequest {}).await
        });
    }

    fn confirm_sandbox(
        &mut self,
        change: fn(&mut SandboxPreferences),
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let (Some(form), Some(status), Some(prefs)) = (
            self.sandbox_form.as_mut(),
            self.sandbox.data(),
            self.preferences.data().and_then(|p| p.sandbox.as_ref()),
        ) else {
            return;
        };
        if self.preferences.loading()
            || form.confirming
            || form.paths.read(cx).composing()
            || form.hosts.read(cx).composing()
        {
            return;
        }
        let mut draft = form.lists(prefs, cx);
        change(&mut draft);
        let Some(request) = update(prefs, draft, status) else {
            return;
        };
        form.confirming = true;
        let original = form.paths.entity_id();
        let prompt = window.prompt(
            PromptLevel::Warning,
            tt("settings.sandbox.confirm"),
            Some(tt("settings.sandbox.confirmHint")),
            &[
                PromptButton::cancel(tt("common.action.cancel")),
                PromptButton::new(tt("common.action.save")),
            ],
            cx,
        );
        cx.spawn(async move |owner, cx| {
            let answer = prompt.await;
            let _ = owner.update(cx, |this, cx| {
                let Some(form) = this
                    .sandbox_form
                    .as_mut()
                    .filter(|f| f.paths.entity_id() == original)
                else {
                    return;
                };
                form.confirming = false;
                if matches!(answer, Ok(1)) {
                    this.sandbox_form = None;
                    this.load_preferences(Some(request), cx);
                }
                cx.notify();
            });
        })
        .detach();
        cx.notify();
    }

    pub(super) fn sandbox_options(
        &mut self,
        theme: Theme,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Div {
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
                tt("settings.appearance.loadError"),
                theme,
                cx.listener(|this, _, _, cx| this.load_sandbox(cx)),
            );
        };
        let body = column()
            .min_w_0()
            .flex_none()
            .gap(px(8.))
            .child(
                pane::section(tt("diagnostics.check.sandbox"), theme)
                    .child(div().flex_1().child(status.platform.clone()))
                    .child(
                        icon_button(
                            "refresh-sandbox",
                            "refresh",
                            tt("common.action.refresh"),
                            theme,
                        )
                        .on_click(cx.listener(|this, _, _, cx| this.load_sandbox(cx))),
                    ),
            )
            .when_some(availability(status), |body, message| {
                body.child(div().text_color(theme.warn).child(message))
            })
            .child(
                div()
                    .text_color(theme.muted)
                    .child(tt("settings.sandbox.description")),
            );
        let Some(prefs) = self
            .preferences
            .data()
            .and_then(|prefs| prefs.sandbox.as_ref())
        else {
            return body.child(pane::empty(
                "box",
                tt("diagnostics.check.sandbox"),
                tt("session.history.grouping.none"),
                theme,
            ));
        };
        let form = self
            .sandbox_form
            .get_or_insert_with(|| Form::new(prefs, window, cx));
        let locked = !status.supported || form.confirming;
        let dirty = form.lists(prefs, cx) != *prefs;
        let toggle = |id: &'static str,
                      label: &'static str,
                      enabled: bool,
                      disabled: bool,
                      change: fn(&mut SandboxPreferences)| {
            pane::setting(
                label,
                pane::switch(id, label, enabled, theme)
                    .disabled(locked || disabled || dirty)
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.confirm_sandbox(change, window, cx)
                    })),
                theme,
            )
        };
        let field = |label: &'static str, input: &Entity<TextInput>| {
            let value = if locked {
                div()
                    .text_color(theme.disabled)
                    .child(input.read(cx).value().to_owned())
                    .into_any_element()
            } else {
                input.clone().into_any_element()
            };
            pane::field(label, value, theme)
        };
        let hint = |text: &'static str| div().text_color(theme.muted).child(text);
        body.child(toggle(
            "sandbox-enabled",
            tt("settings.sandbox.enabled"),
            status.required_by_policy || prefs.enabled,
            status.required_by_policy,
            |draft| draft.enabled = !draft.enabled,
        ))
        .child(hint(if status.required_by_policy {
            tt("settings.sandbox.required")
        } else {
            tt("settings.sandbox.nextCommand")
        }))
        .child(field(tt("settings.sandbox.paths"), &form.paths))
        .child(hint(tt("settings.sandbox.pathHint")))
        .child(field(tt("settings.sandbox.hosts"), &form.hosts))
        .child(div().text_color(theme.muted).child(format_tt(
            "settings.sandbox.hostHint",
            &[&status.builtin_hosts.join(", ")],
        )))
        .when(dirty, |body| {
            body.child(
                row()
                    .gap(px(8.))
                    .child(
                        button("sandbox-save", tt("common.action.save"), theme)
                            .primary()
                            .disabled(locked)
                            .on_click(cx.listener(|this, _, window, cx| {
                                this.confirm_sandbox(|_| {}, window, cx)
                            })),
                    )
                    .child(
                        button("sandbox-cancel", tt("common.action.cancel"), theme)
                            .disabled(locked)
                            .on_click(cx.listener(|this, _, _, cx| {
                                this.sandbox_form = None;
                                cx.notify();
                            })),
                    ),
            )
        })
        .child(pane::section(tt("settings.sandbox.access"), theme))
        .child(toggle(
            "sandbox-localhost",
            tt("settings.sandbox.localhost"),
            prefs.allow_localhost,
            false,
            |draft| draft.allow_localhost = !draft.allow_localhost,
        ))
        .child(hint(tt("settings.sandbox.localhostHint")))
        .child(toggle(
            "sandbox-auto",
            tt("settings.sandbox.autoAllow"),
            prefs.auto_allow_bash,
            false,
            |draft| draft.auto_allow_bash = !draft.auto_allow_bash,
        ))
        .child(hint(tt("settings.sandbox.autoHint")))
        .child(toggle(
            "sandbox-outside",
            tt("settings.sandbox.outside"),
            !status.outside_refused_by_policy && prefs.outside_without_prompt,
            status.outside_refused_by_policy,
            |draft| draft.outside_without_prompt = !draft.outside_without_prompt,
        ))
        .child(hint(if status.outside_refused_by_policy {
            tt("settings.sandbox.outsideBlocked")
        } else {
            tt("settings.sandbox.outsideHint")
        }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn patches_preserve_other_fields_and_cannot_override_policy() {
        let saved = SandboxPreferences {
            enabled: true,
            allowed_hosts: vec!["api.example.com".into()],
            ..Default::default()
        };
        let status = GetSandboxStatusResponse {
            supported: true,
            required_by_policy: true,
            outside_refused_by_policy: true,
            ..Default::default()
        };
        let mut draft = saved.clone();
        assert!(update(&saved, draft.clone(), &status).is_none());
        draft.enabled = false;
        assert!(update(&saved, draft.clone(), &status).is_none());
        draft.enabled = true;
        draft.outside_without_prompt = true;
        assert!(update(&saved, draft.clone(), &status).is_none());
        draft.outside_without_prompt = false;
        draft.allowed_write_paths = lines("  ~/src  \r\n\n /tmp/example  ");
        assert_eq!(draft.allowed_write_paths, ["~/src", "/tmp/example"]);
        assert!(update(&saved, draft.clone(), &Default::default()).is_none());
        let request = update(&saved, draft.clone(), &status).unwrap();
        assert_eq!(
            request,
            UpdateUserPreferencesRequest {
                sandbox: Some(draft),
                ..Default::default()
            }
        );
        assert!(saved.allowed_write_paths.is_empty());
    }

    #[test]
    fn unsupported_devices_do_not_claim_full_access_under_a_mandatory_policy() {
        let mut status = GetSandboxStatusResponse {
            platform: "test".into(),
            required_by_policy: true,
            ..Default::default()
        };
        assert_eq!(
            availability(&status).as_deref(),
            Some(tt("settings.sandbox.unsupportedRequired"))
        );
        status.required_by_policy = false;
        assert!(availability(&status).unwrap().contains("test"));
        status.supported = true;
        assert_eq!(availability(&status), None);
    }
}
