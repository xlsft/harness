//! Account usage reports, permission-scoped filtering and CSV exports.
mod chart;
mod report;

use super::{PaneContext, Resource};
use crate::panes::file_actions::download;
use chrono::{Days, Utc};
use gpui::{AnyView, App, Context, Div, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, menu_item, pane, row, spinner};
use harness_wire::harness::{
    auth::v1::{ExportUsageCsvRequest, GetMyAccessResponse},
    llm::v1::{GetMyUsageRequest, GetUsageRequest, GetUsageResponse, UsageRange, UsageUser},
};

const DIRECTORY_DAYS: u64 = 90;

#[derive(Clone, Default, PartialEq)]
enum Scope {
    #[default]
    Mine,
    Everyone,
    User(String),
}

struct Usage {
    ctx: PaneContext,
    days: u64,
    scope: Scope,
    access: Resource<GetMyAccessResponse>,
    directory: Resource<Vec<UsageUser>>,
    report: Resource<GetUsageResponse>,
    export: Resource<Option<i32>>,
    chart: chart::Chart,
}

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Usage>| {
        let service = ctx.service.clone();
        let mut usage = Usage {
            ctx,
            days: 30,
            scope: Scope::Mine,
            access: Resource::default(),
            directory: Resource::default(),
            report: Resource::default(),
            export: Resource::default(),
            chart: chart::Chart::default(),
        };
        usage.access.load_then(
            cx,
            |this| &mut this.access,
            async move { service.get_my_access(Default::default()).await },
            |this, cx| {
                if !this.can_read_all() {
                    return;
                }
                let service = this.ctx.service.clone();
                this.directory
                    .load(cx, |this| &mut this.directory, async move {
                        Ok(service
                            .get_usage(GetUsageRequest {
                                range: Some(range(DIRECTORY_DAYS)),
                                ..Default::default()
                            })
                            .await?
                            .users)
                    });
            },
        );
        usage.load(cx);
        usage
    })
    .into()
}

fn range(days: u64) -> UsageRange {
    UsageRange {
        from: (Utc::now() - Days::new(days)).to_rfc3339(),
        // As in the browser client, fall back to UTC if the host has no IANA zone.
        time_zone: iana_time_zone::get_timezone().unwrap_or_else(|_| "UTC".into()),
        ..Default::default()
    }
}

fn period(days: u64) -> String {
    if days == 1 {
        tt("settings.usage.day").into()
    } else {
        format_tt("settings.usage.days", &[&days])
    }
}

fn name(user: &UsageUser) -> &str {
    [&user.name, &user.username, &user.email]
        .into_iter()
        .find(|label| !label.is_empty())
        .unwrap_or(&user.user_id)
}

impl Scope {
    fn target(&self, privileged: bool) -> Option<&str> {
        match self {
            Self::Everyone if privileged => Some(""),
            Self::User(id) if privileged && !id.trim().is_empty() => Some(id),
            _ => None,
        }
    }

    fn label<'a>(&'a self, users: &'a [UsageUser]) -> &'a str {
        match self {
            Self::Mine => tt("settings.usage.mine"),
            Self::Everyone => tt("settings.usage.all"),
            Self::User(id) => users
                .iter()
                .find(|user| &user.user_id == id)
                .map_or(id, name),
        }
    }
}

impl Usage {
    fn can_read_all(&self) -> bool {
        self.access
            .data()
            .is_some_and(|access| access.capabilities.iter().any(|key| key == "usage.read"))
    }

    fn filter(&mut self, days: u64, scope: Scope, cx: &mut Context<Self>) {
        if self.export.loading()
            || (scope != Scope::Mine && scope.target(self.can_read_all()).is_none())
        {
            return;
        }
        self.days = days;
        self.scope = scope;
        self.load(cx);
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        self.export.clear();
        let service = self.ctx.service.clone();
        let target = self.scope.target(self.can_read_all()).map(str::to_owned);
        let range = Some(range(self.days));
        self.report.load_then(
            cx,
            |this| &mut this.report,
            async move {
                if let Some(user_id) = target {
                    service.get_usage(GetUsageRequest { range, user_id }).await
                } else {
                    let result = service.get_my_usage(GetMyUsageRequest { range }).await?;
                    Ok(GetUsageResponse {
                        report: result.report,
                        users: Vec::new(),
                    })
                }
            },
            |this, _| {
                if let Some(report) = this.report.data().and_then(|data| data.report.as_ref()) {
                    this.chart.update(report);
                }
            },
        );
    }

    fn export(&mut self, cx: &mut Context<Self>) {
        if self.export.loading() {
            return;
        }
        let target = self.scope.target(self.can_read_all()).map(str::to_owned);
        if self.scope != Scope::Mine && target.is_none() {
            return;
        }
        let service = self.ctx.service.clone();
        let from = range(self.days).from;
        let task = download(cx, "harness-usage.csv", async move {
            let user_id = match target {
                Some(user_id) => user_id,
                None => service
                    .get_me(Default::default())
                    .await?
                    .user
                    .map(|user| user.id)
                    .filter(|id| !id.trim().is_empty())
                    .ok_or_else(|| tt("settings.usage.identity").to_owned())?,
            };
            let result = service
                .export_usage_csv(ExportUsageCsvRequest {
                    from,
                    user_id,
                    ..Default::default()
                })
                .await?;
            Ok((result.csv, result.truncated.then_some(result.rows)))
        });
        self.export.load(cx, |this| &mut this.export, task);
    }

    fn filters(&self, cx: &Context<Self>) -> Div {
        let theme = Theme::current();

        let choices = [1, 7, 30, DIRECTORY_DAYS].into_iter().map(|days| {
            menu_item(period(days))
                .selected(self.days == days)
                .on_click(
                    cx.listener(move |this, _, _, cx| this.filter(days, this.scope.clone(), cx)),
                )
        });
        let disabled = self.export.loading();
        row()
            .flex_wrap()
            .gap(px(8.))
            .flex_none()
            .child(
                pane::select_menu("usage-range", period(self.days))
                    .items(choices)
                    .disabled(disabled),
            )
            .when(self.can_read_all(), |bar| {
                let users = self.directory.data().map(Vec::as_slice).unwrap_or_default();
                let scopes = [Scope::Mine, Scope::Everyone].into_iter().chain(
                    users
                        .iter()
                        .filter(|user| !user.user_id.is_empty())
                        .map(|user| Scope::User(user.user_id.clone())),
                );
                let choices = scopes.map(|scope| {
                    menu_item(scope.label(users).to_owned())
                        .selected(self.scope == scope)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.filter(this.days, scope.clone(), cx)
                        }))
                });
                bar.child(
                    pane::select_menu("usage-scope", self.scope.label(users).to_owned())
                        .items(choices)
                        .disabled(disabled),
                )
            })
            .child(
                button("usage-export", tt("settings.usage.export"))
                    .disabled(disabled)
                    .on_click(cx.listener(|this, _, _, cx| this.export(cx))),
            )
            .when(disabled, |bar| {
                bar.child(spinner("usage-saving", 14., theme.accent))
            })
            .when(
                self.report
                    .data()
                    .and_then(|data| data.report.as_ref())
                    .is_some_and(report::priced),
                |bar| {
                    bar.child(div().flex_1()).child(
                        pane::filter_tabs().children(
                            [
                                ("usage-tokens", tt("settings.usage.tokens"), false),
                                ("usage-cost", tt("settings.usage.cost"), true),
                            ]
                            .map(|(id, label, cost)| {
                                pane::filter_tab(id, label, self.chart.cost == cost).on_click(
                                    cx.listener(move |this, _, _, cx| {
                                        this.chart.cost = cost;
                                        cx.notify()
                                    }),
                                )
                            }),
                        ),
                    )
                },
            )
    }
}

impl Render for Usage {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        let mut view = pane::body("usage-report")
            .gap(px(12.))
            .child(
                pane::caption(tt("settings.usage.title"), tt("settings.usage.description"))
                    .flex_none(),
            )
            .child(self.filters(cx))
            .when_some(self.export.error(), |view, error| {
                view.child(pane::error(error.to_owned()))
            })
            .when_some(self.export.data().copied().flatten(), |view, rows| {
                view.child(
                    div()
                        .text_color(theme.warn)
                        .child(format_tt("settings.usage.truncated", &[&rows])),
                )
            });
        if let Some(error) = self.report.error() {
            return view.child(pane::retry(
                error.to_owned(),
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        let Some(result) = self.report.data() else {
            return view.child(pane::loading());
        };
        if let Some(report) = &result.report {
            view = view
                .child(report::summary(report))
                .child(self.chart.render(report, cx));
            if !report.models.is_empty() {
                view = view
                    .child(self.chart.models(report))
                    .child(report::classes(report));
            }
        } else {
            view = view.child(tt("settings.usage.empty"));
        }
        if !result.users.is_empty() && self.can_read_all() {
            view = view.child(report::users(&result.users, cx));
        }
        view
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bucket_boundaries_use_the_device_zone() {
        let request = range(7);
        assert_eq!(
            request.time_zone,
            iana_time_zone::get_timezone().unwrap_or_else(|_| "UTC".to_owned())
        );
        assert!(request.to.is_empty());
        assert!(chrono::DateTime::parse_from_rfc3339(&request.from).is_ok());
    }

    #[test]
    fn a_missing_identity_never_becomes_an_everyone_filter() {
        assert_eq!(Scope::Mine.target(true), None);
        assert_eq!(Scope::Everyone.target(false), None);
        assert_eq!(Scope::User(" ".into()).target(true), None);
        assert_eq!(Scope::User("person".into()).target(false), None);
        assert_eq!(Scope::User("person".into()).target(true), Some("person"));
        assert_eq!(Scope::Everyone.target(true), Some(""));
    }
}
