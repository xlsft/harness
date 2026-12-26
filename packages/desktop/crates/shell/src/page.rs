//! A page owns the central workspace. The session layout stays mounted behind it.
use super::{Shell, panes::Pane};
use gpui::{AnyView, Context, Div, FocusHandle, Window, prelude::*};
use harness_ui::column;

pub(super) struct Page {
    pub(super) route: Pane,
    pub(super) view: AnyView,
    focus: FocusHandle,
}

impl Pane {
    pub(super) fn is_page(self) -> bool {
        matches!(
            self,
            Self::Artifacts
                | Self::Extensions
                | Self::Inbox
                | Self::Issues
                | Self::Scheduled
                | Self::Attempts
        ) || self.id() == "knowledge"
    }
}

impl Page {
    pub(super) fn content(&self) -> Div {
        column()
            .debug_selector(|| format!("page-{}", self.route.id()))
            .track_focus(&self.focus)
            .flex_1()
            .min_w_0()
            .min_h_0()
            .h_full()
            .overflow_hidden()
            .child(self.view.clone())
    }
}

impl Shell {
    pub(super) fn current_destination(&self) -> Option<Pane> {
        self.page
            .as_ref()
            .map(|page| page.route)
            .or_else(|| self.panes.active())
    }

    pub(super) fn show_page(
        &mut self,
        route: Pane,
        section: Option<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let context = self.pane_context(route.uses_session(), section.clone(), cx);
        self.history.page(route, section);
        self.focus_composer = false;
        self.dictation.cancel();
        let focus = cx.focus_handle();
        focus.focus(window);
        self.page = Some(Page {
            route,
            view: route.open(context, window, cx),
            focus,
        });
        cx.notify();
    }

    pub(super) fn return_to_session(&mut self, cx: &mut Context<Self>) {
        if self.page.take().is_some() {
            self.history.visit(self.selected.as_deref());
            cx.notify();
        }
    }
}
