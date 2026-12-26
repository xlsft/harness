mod breakdown;
#[cfg(test)]
mod tests;

use gpui::{AnyView, App, Context, Div, Render, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_session::Session;
use harness_ui::{Theme, button, column, icon_button, pane, row};
use harness_wire::harness::agent::v1::{
    CompactRequest, CompactResponse, GetContextUsageRequest, GetContextUsageResponse,
    SessionFeature, SessionInfo, SessionStatus, session_event::Event,
};

use super::{PaneContext, resource::Resource};

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|_| Usage {
        ctx,
        usage: Resource::default(),
        compact: Resource::default(),
        expanded: false,
        confirming: false,
        cursor: Cursor::default(),
    })
    .into()
}

struct Usage {
    ctx: PaneContext,
    usage: Resource<GetContextUsageResponse>,
    compact: Resource<CompactResponse>,
    expanded: bool,
    confirming: bool,
    cursor: Cursor,
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Access {
    Missing,
    Unsupported,
    Remote,
    ReadOnly,
    Busy,
    Ready,
}

fn access(info: &SessionInfo, idle: bool) -> Access {
    if info
        .unsupported_features()
        .any(|feature| feature == SessionFeature::ContextBreakdown)
    {
        return Access::Unsupported;
    }
    if info.remote {
        return Access::Remote;
    }
    if info.archived
        || info
            .unsupported_features()
            .any(|feature| feature == SessionFeature::Compaction)
    {
        return Access::ReadOnly;
    }
    if !idle || info.status() != SessionStatus::Idle {
        return Access::Busy;
    }
    Access::Ready
}

#[derive(Default)]
struct Cursor {
    log: String,
    seen: usize,
    idle: Option<bool>,
}

impl Cursor {
    fn current(&self, session: &Session) -> bool {
        self.log == session.log_id() && self.seen == session.events().len()
    }

    // The host notifies this view on session updates. Inspect only new events on each delta.
    fn advance(&mut self, session: &Session) -> bool {
        let events = session.events();
        let idle = session
            .info()
            .is_some_and(|info| info.status() == SessionStatus::Idle)
            && !session.turn_running()
            && session.caught_up();
        let reset = self.log != session.log_id() || self.seen > events.len();
        let refresh = reset
            || self.idle.is_none()
            || (idle && self.idle == Some(false))
            || events[self.seen..].iter().any(|frame| {
                matches!(
                    frame.event,
                    Some(Event::Compacted(_) | Event::TurnFinished(_))
                )
            });
        if reset {
            self.log = session.log_id().to_owned();
        }
        self.seen = events.len();
        self.idle = Some(idle);
        refresh
    }
}

impl Usage {
    fn access(&self) -> Access {
        let Some(session) = self
            .ctx
            .session
            .as_ref()
            .and_then(|session| session.read().ok())
        else {
            return Access::Missing;
        };
        let Some(info) = session.info().filter(|info| info.id == self.ctx.session_id) else {
            return Access::Missing;
        };
        access(info, session.writable() && !session.turn_running())
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        if matches!(
            self.access(),
            Access::Missing | Access::Remote | Access::Unsupported
        ) {
            return;
        }
        let ctx = self.ctx.clone();
        self.usage.refresh(cx, |this| &mut this.usage, async move {
            ctx.service
                .get_context_usage(GetContextUsageRequest {
                    session_id: ctx.session_id,
                })
                .await
        });
    }

    fn eligible(&self) -> bool {
        self.access() == Access::Ready
            && !self.compact.loading()
            && !self.usage.loading()
            && self
                .usage
                .data()
                .and_then(|data| data.usage.as_ref())
                .is_some_and(|usage| !usage.compacting)
    }

    fn compact(&mut self, cx: &mut Context<Self>) {
        if !std::mem::take(&mut self.confirming)
            || !self.eligible()
            || !self
                .ctx
                .session
                .as_ref()
                .and_then(|session| session.read().ok())
                .is_some_and(|session| self.cursor.current(&session))
        {
            cx.notify();
            return;
        }
        let ctx = self.ctx.clone();
        self.compact.load_then(
            cx,
            |this| &mut this.compact,
            async move {
                ctx.service
                    .compact(CompactRequest {
                        session_id: ctx.session_id,
                        ..Default::default()
                    })
                    .await
            },
            |this, cx| this.load(cx),
        );
    }

    fn controls(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let mut controls = column().gap(px(6.)).text_size(px(12.));
        if let Some(error) = self.compact.error() {
            controls = controls.child(pane::error(error.to_owned(), theme));
        } else if let Some(result) = self.compact.data() {
            controls = controls.child(format_tt(
                "session.context.compact.result",
                &[&result.tokens_before, &result.tokens_after],
            ));
        }
        if self.confirming {
            return controls
                .child(tt("session.context.compact.confirmTitle"))
                .child(tt("session.context.compact.confirmDescription"))
                .child(
                    row()
                        .gap(px(6.))
                        .child(
                            button("cancel", tt("common.action.cancel"), theme).on_click(
                                cx.listener(|this, _, _, cx| {
                                    this.confirming = false;
                                    cx.notify();
                                }),
                            ),
                        )
                        .child(
                            button("confirm", tt("session.context.compact.action"), theme)
                                .primary()
                                .on_click(cx.listener(|this, _, _, cx| this.compact(cx))),
                        ),
                );
        }
        let compacting = self.compact.loading()
            || self
                .usage
                .data()
                .and_then(|data| data.usage.as_ref())
                .is_some_and(|usage| usage.compacting);
        let label = if compacting {
            tt("session.context.compact.inProgress")
        } else {
            tt("session.context.compact.action")
        };
        controls
            .when(!compacting && self.access() == Access::Busy, |view| {
                view.child(
                    div()
                        .text_color(theme.muted)
                        .child(tt("session.context.compact.busy")),
                )
            })
            .child(
                button("compact", label, theme)
                    .disabled(!self.eligible())
                    .on_click(cx.listener(|this, _, _, cx| {
                        this.confirming = this.eligible();
                        cx.notify();
                    })),
            )
    }
}

impl Render for Usage {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        let frame = pane::frame(theme);
        let access = self.access();
        let reason = match access {
            Access::Missing => Some(tt("session.context.breakdown.noSession")),
            Access::Unsupported => Some(tt("session.context.breakdown.unsupported")),
            Access::Remote => Some(tt("session.context.breakdown.remote")),
            _ => None,
        };
        if let Some(reason) = reason {
            self.confirming = false;
            self.usage.clear();
            self.cursor = Cursor::default();
            return frame.child(pane::empty(
                "",
                tt("session.context.breakdown.unavailable"),
                reason,
                theme,
            ));
        }
        if let Some(session) = self
            .ctx
            .session
            .as_ref()
            .and_then(|session| session.read().ok())
        {
            self.confirming &= self.cursor.current(&session);
            if self.cursor.advance(&session) && !self.compact.loading() {
                cx.defer_in(window, |this, _, cx| this.load(cx));
            }
        }
        self.confirming &= self.eligible();
        let frame = frame.child(
            pane::toolbar(theme).child(
                icon_button("refresh", "refresh", tt("common.action.refresh"), theme)
                    .disabled(self.usage.loading() || self.compact.loading())
                    .on_click(cx.listener(|this, _, _, cx| this.load(cx))),
            ),
        );
        if let Some(error) = self.usage.error() {
            return frame.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        }
        let Some(data) = self.usage.data() else {
            return frame.child(pane::loading(theme));
        };
        let Some(usage) = &data.usage else {
            return frame.child(pane::retry(
                tt("session.context.breakdown.unavailable"),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            ));
        };
        frame.child(
            pane::body("usage", theme)
                .child(self.breakdown(usage, theme, cx))
                .when(access != Access::ReadOnly, |body| {
                    body.child(self.controls(theme, cx))
                }),
        )
    }
}
