use crate::{Theme, column, row};
use gpui::{AnyElement, App, Div, Window, canvas, div, prelude::*, px};

const COMPACT_WIDTH: f32 = 320.;

/// The strip and the controls have separate slots because the strip moves below the controls.
#[derive(IntoElement)]
pub struct WorkspaceHeader {
    title: Option<&'static str>,
    label: Option<&'static str>,
    strip: Option<AnyElement>,
    actions: Vec<AnyElement>,
    controls: Option<Div>,
}

/// Start a workspace header, optionally displaying a title beside the tabs.
pub fn workspace_header(title: Option<&'static str>) -> WorkspaceHeader {
    WorkspaceHeader {
        title,
        label: None,
        strip: None,
        actions: Vec::new(),
        controls: None,
    }
}

impl ParentElement for WorkspaceHeader {
    fn extend(&mut self, elements: impl IntoIterator<Item = AnyElement>) {
        self.actions.extend(elements);
    }
}

impl WorkspaceHeader {
    /// Keep the tab list and its optional add button together at any width.
    pub fn strip(mut self, strip: impl IntoElement) -> Self {
        self.strip = Some(strip.into_any_element());
        self
    }

    /// Provide the fallback title and the shell's window controls.
    pub fn controls(mut self, label: &'static str, controls: Div) -> Div {
        self.label = Some(label);
        self.controls = Some(controls);
        div().flex_none().min_w_0().w_full().child(self)
    }
}

impl RenderOnce for WorkspaceHeader {
    fn render(mut self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = Theme::current();
        let state = window.use_keyed_state("compact-header", cx, |_, _| false);
        let compact = *state.read(cx);
        let title = self.title.or(self.label.filter(|_| compact));
        let inline = if compact { None } else { self.strip.take() };
        let actions = row()
            .h(px(43.))
            .flex_none()
            .min_w_0()
            .when(!compact, |row| row.pr(px(6.)))
            .when_some(title, |row, title| {
                row.child(
                    div()
                        .min_w_0()
                        .px(px(if compact { 6. } else { 12. }))
                        .text_size(px(if compact { 12. } else { 14. }))
                        .text_color(theme.strong)
                        .truncate()
                        .child(title),
                )
            })
            .child(inline.unwrap_or_else(|| div().flex_1().into_any_element()))
            .children(self.actions)
            .when_some(self.controls, |row, controls| {
                row.child(controls.when(compact, |controls| controls.gap(px(0.)).pl(px(0.))))
            });
        column()
            .relative()
            .min_w_0()
            .w_full()
            .flex_none()
            .border_b_1()
            .border_color(theme.line)
            .child(actions)
            .when_some(self.strip, |header, strip| {
                header.child(
                    row()
                        .min_w_0()
                        .flex_none()
                        .h(px(36.))
                        .border_t_1()
                        .border_color(theme.line)
                        .child(strip),
                )
            })
            .child(
                canvas(
                    |_, _, _| (),
                    move |bounds, _, _, cx| {
                        let next = bounds.size.width < px(COMPACT_WIDTH);
                        if compact != next {
                            cx.defer(move |cx| {
                                state.update(cx, |value, cx| {
                                    *value = next;
                                    cx.notify();
                                })
                            });
                        }
                    },
                )
                .absolute()
                .inset_0(),
            )
    }
}
