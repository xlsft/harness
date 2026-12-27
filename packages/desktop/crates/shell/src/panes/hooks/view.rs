use gpui::{Context, Div, Render, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, icon_button, mono, pane, panel, row};

use super::{ConfiguredHook, Hooks, Status};

impl Render for Hooks {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        let frame = pane::frame();
        if let Some(hash) = &self.review
            && let Some(list) = self.list.data()
        {
            let hash = hash.as_str();
            let affected = list
                .hooks
                .iter()
                .filter(|hook| hook.trust_hash == hash)
                .map(|hook| details(hook, cx));
            let cancel = button("cancel", tt("common.action.cancel")).on_click(cx.listener(
                |this, _, _, cx| {
                    this.review = None;
                    cx.notify();
                },
            ));
            let confirm = button("confirm", tt("hooks.trust.confirm"))
                .disabled(!self.available(hash))
                .on_click(cx.listener({
                    let hash = hash.to_owned();
                    move |this, _, _, cx| this.confirm(&hash, cx)
                }));
            let warning = tt("hooks.trust.warning");
            return frame.child(
                pane::body("hook-review")
                    .child(div().text_color(theme.warn).child(warning))
                    .children(affected)
                    .child(row().gap(px(6.)).child(cancel).child(confirm)),
            );
        }

        let frame = frame.child(
            pane::toolbar().justify_end().child(
                icon_button("refresh", "refresh", tt("common.action.refresh"))
                    .disabled(self.preferences.loading())
                    .on_click(cx.listener(|this, _, _, cx| this.load(cx))),
            ),
        );
        let enabled = self.enabled();
        let description = tt("hooks.description");
        let scope = tt("hooks.preferences.scope");
        let toggle = pane::switch(
            "hooks-enabled",
            tt("hooks.preferences.enabled"),
            enabled.unwrap_or(true),
        )
        .disabled(enabled.is_none() || self.preferences.loading())
        .on_click(cx.listener(|this, _, _, cx| this.toggle(cx)));
        let mut body = pane::body("hooks")
            .text_size(px(12.))
            .text_color(theme.muted)
            .child(div().child(description))
            .child(
                panel()
                    .flex_none()
                    .p(px(10.))
                    .gap(px(4.))
                    .child(
                        row()
                            .justify_between()
                            .child(tt("hooks.preferences.enabled"))
                            .child(toggle),
                    )
                    .child(div().text_color(theme.muted).child(scope)),
            );
        if let Some(message) = self.preferences.error() {
            body = body.child(pane::retry(
                message.to_owned(),
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        body = body.child(pane::section(tt("hooks.configuration.title")));
        if let Some(message) = self.list.error()
            && self.preferences.error().is_none()
        {
            body = body.child(pane::retry(
                message.to_owned(),
                cx.listener(|this, _, _, cx| this.refresh(cx)),
            ));
        }
        if self.list.loading() {
            body = body.child(pane::loading());
        }
        if let Some(list) = self.list.data() {
            let scope = if list.cwd.is_empty() {
                tt("hooks.configuration.globalScope").to_owned()
            } else {
                format_tt("hooks.configuration.projectScope", &[&list.cwd])
            };
            body = body.child(div().child(scope));
            if list.hooks.is_empty() {
                body = body.child(pane::empty("", tt("hooks.configuration.empty"), ""));
            }
            for (index, hook) in list.hooks.iter().enumerate() {
                let mut item = details(hook, cx);
                if hook.status() == Status::NeedsDeviceTrust {
                    let hash = hook.trust_hash.clone();
                    if let Some(message) = self.trust.get(&hash).and_then(|save| save.error()) {
                        item = item.child(div().text_color(theme.bad).child(message.to_owned()));
                    }
                    item = item.child(
                        row().child(
                            button(("trust-hook", index), tt("hooks.trust.grant"))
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

fn details(hook: &ConfiguredHook, cx: &Context<Hooks>) -> Div {
    let theme = Theme::current();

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
    let mut source = format_tt("hooks.handler.source", &[&hook.handler_type, &hook.source]);
    if !hook.source_path.is_empty() {
        source.push_str(&format!(" ({})", hook.source_path));
    }
    if hook.timeout_seconds != 0 {
        source.push(' ');
        source.push_str(&format_tt(
            "hooks.handler.timeout",
            &[&hook.timeout_seconds],
        ));
    }
    if hook.r#async {
        source.push(' ');
        source.push_str(tt("hooks.handler.async"));
    }
    let (label, color) = match hook.status() {
        Status::Active => (tt("hooks.status.active"), theme.ok),
        Status::Disabled => (tt("common.status.off"), theme.muted),
        Status::NeedsWorkspaceTrust => (tt("workspace.trust.untrustedFolder"), theme.warn),
        Status::NeedsDeviceTrust => (tt("hooks.status.untrusted"), theme.warn),
        Status::BlockedByPolicy => (tt("hooks.status.policyBlocked"), theme.warn),
        Status::Unsupported | Status::Unspecified => (tt("hooks.status.inactive"), theme.warn),
    };
    panel()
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
