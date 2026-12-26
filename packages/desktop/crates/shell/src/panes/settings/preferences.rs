use super::Settings;
use gpui::{AppContext, Context, Div, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, column, menu_item, pane, spinner, tooltip};
use harness_wire::harness::agent::v1::{UpdateUserPreferencesRequest, UserPreferences};

impl Settings {
    pub(super) fn load_preferences(
        &mut self,
        patch: Option<UpdateUserPreferencesRequest>,
        cx: &mut Context<Self>,
    ) {
        if self.preferences.loading() {
            return;
        }
        let service = self.ctx.service.clone();
        self.preferences.refresh_then(
            cx,
            |this| &mut this.preferences,
            async move { service.preferences(patch).await },
            |this, cx| {
                if this.section == "memory" && this.notes.is_none() {
                    this.notes = Some(cx.new(|cx| super::memory::Notes::new(this.ctx.clone(), cx)));
                }
            },
        );
    }

    pub(super) fn preference_options(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let mut body = column().min_w_0().flex_none().gap(px(8.));
        if let Some(error) = self.preferences.error() {
            body = body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load_preferences(None, cx)),
            ));
        }
        let Some(prefs) = self.preferences.data() else {
            return body.when(self.preferences.loading(), |body| {
                body.child(pane::loading(theme))
            });
        };
        let pending = self.preferences.loading();
        body = body.when(pending, |body| {
            body.child(spinner("preferences-saving", 14., theme.muted))
        });
        macro_rules! switch {
            ($key:ident, $title:expr) => {
                self.toggle(
                    stringify!($key),
                    $title,
                    prefs.$key,
                    |enabled| UpdateUserPreferencesRequest {
                        $key: Some(enabled),
                        ..Default::default()
                    },
                    theme,
                    cx,
                )
            };
        }
        if self.section == "memory" {
            return body
                .child(pane::section(tt("settings.memory.title"), theme))
                .child(
                    div()
                        .text_color(theme.muted)
                        .child(tt("settings.memory.hint")),
                )
                .child(switch!(
                    auto_memory_enabled,
                    tt("settings.memory.autoMemory")
                ))
                .child(
                    div()
                        .text_color(theme.muted)
                        .child(tt("settings.memory.off")),
                )
                .children(self.notes.clone());
        }
        let forced = prefs
            .managed_policy
            .as_ref()
            .and_then(|policy| policy.defer_builtin_tools);
        body.child(pane::section(tt("session.context.title"), theme))
            .child(
                div()
                    .text_color(theme.muted)
                    .child(tt("settings.preferences.syncHint")),
            )
            .child(self.threshold(prefs, theme, cx))
            .child(switch!(
                compact_idle_sessions,
                tt("settings.context.compactIdle")
            ))
            .child(if let Some(value) = forced {
                let label = tt("settings.context.deferTools");
                div()
                    .id("managed-defer")
                    .tooltip(tooltip(tt("settings.preferences.managed")))
                    .child(pane::setting(
                        label,
                        pane::switch("defer_builtin_tools", label, value, theme).disabled(true),
                        theme,
                    ))
                    .child(
                        div()
                            .text_color(theme.muted)
                            .child(tt("settings.preferences.managed")),
                    )
                    .into_any_element()
            } else {
                switch!(defer_builtin_tools, tt("settings.context.deferTools")).into_any_element()
            })
            .child(pane::section(tt("settings.languageServers.title"), theme))
            .child(switch!(lsp_enabled, tt("settings.languageServers.tool")))
            .child(switch!(
                lsp_diagnostics,
                tt("settings.languageServers.diagnostics")
            ))
            .child(switch!(
                lsp_diagnostics_start_server,
                tt("settings.languageServers.startOnEdit")
            ))
            .child(pane::section(tt("settings.editor.title"), theme))
            .child(switch!(ide_diffs, tt("settings.editor.diffPrompts")))
            .child(switch!(
                ide_review_all_edits,
                tt("settings.editor.reviewAllEdits")
            ))
            .child(pane::section(tt("settings.pullRequests.title"), theme))
            .child(switch!(
                contribution,
                tt("settings.pullRequests.attribution")
            ))
            .child(self.limits(prefs, theme, cx))
    }

    fn toggle(
        &self,
        id: &'static str,
        label: &'static str,
        current: bool,
        patch: fn(bool) -> UpdateUserPreferencesRequest,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Div {
        pane::setting(
            label,
            pane::switch(id, label, current, theme)
                .disabled(self.preferences.loading())
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.load_preferences(Some(patch(!current)), cx)
                })),
            theme,
        )
    }

    fn threshold(&self, prefs: &UserPreferences, theme: Theme, cx: &mut Context<Self>) -> Div {
        let current = prefs.auto_compact_pct;
        let label = |value| {
            if value == 95 {
                tt("settings.context.defaultThreshold").to_owned()
            } else {
                format!("{value}%")
            }
        };
        let choices = [95, 75, 50, 25].map(|value| {
            menu_item(label(value))
                .selected(current == value)
                .on_click(cx.listener(move |this, _, _, cx| {
                    if current != value {
                        this.load_preferences(
                            Some(UpdateUserPreferencesRequest {
                                auto_compact_pct: Some(value),
                                ..Default::default()
                            }),
                            cx,
                        );
                    }
                }))
        });
        pane::setting(
            tt("settings.context.compactThreshold"),
            pane::select_menu("threshold", label(current), theme)
                .disabled(self.preferences.loading())
                .items(choices),
            theme,
        )
    }
}
