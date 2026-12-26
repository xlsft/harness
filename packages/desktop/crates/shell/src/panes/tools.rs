//! A session's tool report and command catalog, in the order supplied by the agent.

mod catalog;
#[cfg(test)]
mod tests;

use gpui::{
    AnyElement, AnyView, App, Context, Entity, Render, Subscription, Window, div, prelude::*, px,
};
use harness_input::{Changed, Placeholder, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, icon_button, pane};
use harness_wire::harness::agent::v1::{
    ListSessionToolsRequest, ListSessionToolsResponse, ListSlashCommandsRequest,
    ListSlashCommandsResponse,
};

use super::{PaneContext, resource::Resource};
use catalog::{command_row, tool_row};

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Tools>| {
        let search = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("common.action.search")),
                window,
                cx,
            )
        });
        let changed = cx.subscribe(&search, |_, _, _: &Changed, cx| cx.notify());
        let session = cx.observe_self(|this, cx| {
            if this.tab == Tab::Tools && this.revision != this.ctx.mcp_revision() {
                this.load(cx);
            }
        });
        let mut pane = Tools {
            ctx,
            search,
            _subscriptions: [changed, session],
            revision: None,
            tab: Tab::Tools,
            catalog: Resource::default(),
        };
        pane.load(cx);
        pane
    })
    .into()
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Tab {
    Tools,
    Commands,
}

enum Catalog {
    Tools(ListSessionToolsResponse),
    Commands(ListSlashCommandsResponse),
}

struct Tools {
    ctx: PaneContext,
    search: Entity<TextInput>,
    _subscriptions: [Subscription; 2],
    revision: Option<(String, u64)>,
    tab: Tab,
    catalog: Resource<Catalog>,
}

impl Tools {
    fn unavailable(&self) -> Option<&'static str> {
        if self.ctx.session_id.is_empty() {
            return Some(tt("tools.catalog.availability.noSession"));
        }
        // Only the slash catalog is relayed to remote sessions.
        if self.tab == Tab::Tools
            && self.ctx.session.as_ref().is_some_and(|session| {
                session
                    .read()
                    .is_ok_and(|session| session.info().is_some_and(|info| info.remote))
            })
        {
            return Some(tt("tools.catalog.availability.remote"));
        }
        None
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        self.revision = self.ctx.mcp_revision();
        if self.unavailable().is_some() {
            self.catalog.clear();
            cx.notify();
            return;
        }
        let session_id = self.ctx.session_id.clone();
        let service = self.ctx.service.clone();
        let tab = self.tab;
        self.catalog.load(cx, |this| &mut this.catalog, async move {
            match tab {
                Tab::Tools => service
                    .list_session_tools(ListSessionToolsRequest { session_id })
                    .await
                    .map(Catalog::Tools),
                Tab::Commands => service
                    .list_slash_commands(ListSlashCommandsRequest {
                        session_id,
                        ..Default::default()
                    })
                    .await
                    .map(Catalog::Commands),
            }
        });
    }

    fn content(&self, theme: Theme, cx: &Context<Self>) -> AnyElement {
        if let Some(error) = self.catalog.error() {
            return pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            )
            .into_any_element();
        }
        let Some(catalog) = self.catalog.data() else {
            return pane::loading(theme).into_any_element();
        };
        let query = self.search.read(cx).value().trim().to_lowercase();
        let mut body = pane::body(("tool-list", self.tab as usize), theme);
        let (empty, rows): (_, Vec<AnyElement>) = match catalog {
            Catalog::Tools(report) => {
                if !report.prompt_bundle_version.is_empty() {
                    body = body.child(pane::section(
                        format_tt(
                            "tools.catalog.promptBundle",
                            &[&report.prompt_bundle_version],
                        ),
                        theme,
                    ));
                }
                if !report.sync_off.is_empty() {
                    body = body.child(
                        div()
                            .text_color(theme.warn)
                            .child(format_tt("tools.catalog.syncDisabled", &[&report.sync_off])),
                    );
                }
                (
                    tt("tools.catalog.empty"),
                    report
                        .tools
                        .iter()
                        .enumerate()
                        .filter_map(|(i, tool)| tool_row(i, tool, &query, theme))
                        .collect(),
                )
            }
            Catalog::Commands(report) => {
                if report.project_skipped_untrusted {
                    body = body.child(
                        div()
                            .text_color(theme.warn)
                            .child(tt("tools.catalog.projectTrustRequired")),
                    );
                }
                if report.listing_budget_chars > 0 {
                    body = body.child(pane::section(
                        format_tt(
                            "tools.catalog.modelListingSize",
                            &[&report.listing_used_chars, &report.listing_budget_chars],
                        ),
                        theme,
                    ));
                }
                (
                    tt("commands.catalog.empty"),
                    report
                        .commands
                        .iter()
                        .enumerate()
                        .filter_map(|(i, command)| {
                            command_row(i, command, &query, theme, &self.ctx)
                        })
                        .collect(),
                )
            }
        };
        if rows.is_empty() {
            let (title, details) = if query.is_empty() {
                (empty, "")
            } else {
                (
                    tt("common.search.noResults"),
                    tt("common.search.refineHint"),
                )
            };
            return body
                .child(pane::empty("search", title, details, theme))
                .into_any_element();
        }
        body.children(rows).into_any_element()
    }
}

impl Render for Tools {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let unavailable = self.unavailable();
        let toolbar = pane::toolbar(theme)
            .children(
                [
                    (Tab::Tools, tt("tools.catalog.title")),
                    (Tab::Commands, tt("tools.catalog.slashCommands")),
                ]
                .map(|(tab, label)| {
                    pane::tab(("tool-tab", tab as usize), label, tab == self.tab, theme).on_click(
                        cx.listener(move |this, _, _, cx| {
                            if this.tab != tab {
                                this.tab = tab;
                                this.load(cx);
                            }
                        }),
                    )
                }),
            )
            .child(div().flex_1())
            .child(
                icon_button(
                    "refresh-tools",
                    "refresh",
                    unavailable.unwrap_or(tt("common.action.refresh")),
                    theme,
                )
                .disabled(self.catalog.loading() || unavailable.is_some())
                .on_click(cx.listener(|this, _, _, cx| this.load(cx))),
            );
        let frame = pane::frame(theme).child(toolbar);
        if let Some(reason) = unavailable {
            return frame.child(pane::empty(
                "box",
                tt("common.status.unavailable"),
                reason,
                theme,
            ));
        }
        frame
            .child(
                pane::field(tt("common.action.search"), self.search.clone(), theme)
                    .px(px(12.))
                    .pt(px(8.)),
            )
            .child(self.content(theme, cx))
    }
}
