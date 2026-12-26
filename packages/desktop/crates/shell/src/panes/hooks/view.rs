use gpui::{Context, Div, Render, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, icon_button, mono, pane, panel, row};

use super::{ConfiguredHook, Hooks, Status};

impl Render for Hooks {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let frame = pane::frame(theme);
        if let Some(hash) = &self.review
            && let Some(list) = self.list.data()
        {
            let hash = hash.as_str();
            let affected = list
                .hooks
                .iter()
                .filter(|hook| hook.trust_hash == hash)
                .map(|hook| details(hook, theme, cx));
            let cancel =
                button("cancel", tt("Cancel"), theme).on_click(cx.listener(|this, _, _, cx| {
                    this.review = None;
                    cx.notify();
                }));
            let confirm = button("confirm", tt("Confirm trust"), theme)
                .disabled(!self.available(hash))
                .on_click(cx.listener({
                    let hash = hash.to_owned();
                    move |this, _, _, cx| this.confirm(&hash, cx)
                }));
            let warning = tt(
                "These hooks will run outside the sandbox with your permissions. Trust them on this machine?",
            );
            return frame.child(
                pane::body("hook-review", theme)
                    .child(div().text_color(theme.warn).child(warning))
                    .children(affected)
                    .child(row().gap(px(6.)).child(cancel).child(confirm)),
            );
        }

        let frame = frame.child(
            pane::toolbar(theme).justify_end().child(
                icon_button("refresh", "refresh", tt("Refresh"), theme)
                    .disabled(self.preferences.loading())
                    .on_click(cx.listener(|this, _, _, cx| this.load(cx))),
            ),
        );
        let enabled = self.enabled();
        let description = tt(
            "Review scripts that check actions or add context during a session. They run outside the sandbox with your permissions. ACP providers use their own hooks.",
        );
        let scope = tt(
            "Saved to your account, so it applies on every machine, and to running sessions from their next hook. Hooks in an organization policy keep running.",
        );
        let toggle = pane::switch(
            "hooks-enabled",
            tt("Run hooks"),
            enabled.unwrap_or(true),
            theme,
        )
        .disabled(enabled.is_none() || self.preferences.loading())
        .on_click(cx.listener(|this, _, _, cx| this.toggle(cx)));
        let mut body = pane::body("hooks", theme)
            .text_size(px(12.))
            .text_color(theme.muted)
            .child(div().child(description))
            .child(
                panel(theme)
                    .flex_none()
                    .p(px(10.))
                    .gap(px(4.))
                    .child(row().justify_between().child(tt("Run hooks")).child(toggle))
                    .child(div().text_color(theme.muted).child(scope)),
            );
        if let Some(message) = self.preferences.error() {
            body = body.child(pane::retry(
                message.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        body = body.child(pane::section(tt("Configured"), theme));
        if let Some(message) = self.list.error()
            && self.preferences.error().is_none()
        {
            body = body.child(pane::retry(
                message.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.refresh(cx)),
            ));
        }
        if self.list.loading() {
            body = body.child(pane::loading(theme));
        }
        if let Some(list) = self.list.data() {
            let scope = if list.cwd.is_empty() {
                tt("What runs whatever the folder. Open a session to see the hooks of its project too.").to_owned()
            } else {
                format_tt(
                    "What runs in {0}. Files changed since the session opened apply from its next start.",
                    &[&list.cwd],
                )
            };
            body = body.child(div().child(scope));
            if list.hooks.is_empty() {
                body = body.child(pane::empty("", tt("No hooks are configured."), "", theme));
            }
            for (index, hook) in list.hooks.iter().enumerate() {
                let mut item = details(hook, theme, cx);
                if hook.status() == Status::NeedsDeviceTrust {
                    let hash = hook.trust_hash.clone();
                    if let Some(message) = self.trust.get(&hash).and_then(|save| save.error()) {
                        item = item.child(div().text_color(theme.bad).child(message.to_owned()));
                    }
                    item = item.child(
                        row().child(
                            button(("trust-hook", index), tt("Trust on this machine"), theme)
                                .disabled(!self.ready(&hash))
                                .on_click(
                                    cx.listener(move |this, _, _, cx| this.review(&hash, cx)),
                                ),
                        ),
                    );
                }
                body = body.child(item);
            }
        }
        frame.child(body)
    }
}

fn details(hook: &ConfiguredHook, theme: Theme, cx: &Context<Hooks>) -> Div {
    let title = if hook.matcher.is_empty() {
        hook.event.clone()
    } else {
        format!("{} · {}", hook.event, hook.matcher)
    };
    let command = if hook.command.is_empty() {
        &hook.handler_type
    } else {
        &hook.command
    };
    let mut source = format_tt("{0} · {1} settings", &[&hook.handler_type, &hook.source]);
    if !hook.source_path.is_empty() {
        source.push_str(&format!(" ({})", hook.source_path));
    }
    if hook.timeout_seconds != 0 {
        source.push(' ');
        source.push_str(&format_tt("· {0} s", &[&hook.timeout_seconds]));
    }
    if hook.r#async {
        source.push(' ');
        source.push_str(tt("· on its own"));
    }
    let (label, color) = match hook.status() {
        Status::Active => (tt("Runs"), theme.ok),
        Status::Disabled => (tt("Off"), theme.muted),
        Status::NeedsWorkspaceTrust => (tt("Folder not trusted"), theme.warn),
        Status::NeedsDeviceTrust => (tt("Not trusted here"), theme.warn),
        Status::BlockedByPolicy => (tt("Blocked by policy"), theme.warn),
        Status::Unsupported | Status::Unspecified => (tt("Does not run"), theme.warn),
    };
    panel(theme)
        .flex_none()
        .min_w_0()
        .p(px(10.))
        .gap(px(4.))
        .text_size(px(12.))
        .child(
            row()
                .flex_wrap()
                .gap(px(4.))
                .justify_between()
                .child(div().min_w_0().text_color(theme.strong).child(title))
                .child(div().text_color(color).child(label)),
        )
        .child(div().font_family(mono(cx)).child(command.clone()))
        .child(
            column()
                .text_color(theme.muted)
                .child(source)
                .when(!hook.reason.is_empty(), |meta| {
                    meta.child(hook.reason.clone())
                }),
        )
}
