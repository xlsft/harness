//! A review supplies editable content. The patch owns line identity and placement.

use std::{collections::BTreeMap, rc::Rc};

use gpui::{AnyElement, App, Div, ElementId, SharedString, Stateful, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};

use super::{Diff, DiffMode, Line};
use crate::{Theme, column, icon_button, list_action, tooltip};

/// Source of a line number. Context and inserted lines use the new file.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum DiffSide {
    Old,
    New,
}

/// A local review anchor that follows the same code across patch refreshes.
#[derive(Clone, Debug, PartialEq, Eq, Hash)]
pub struct DiffAnchor {
    pub side: DiffSide,
    pub line: u32,
    pub code: SharedString,
    pub sign: char,
    pub hunk: usize,
}

impl Line {
    fn anchor(&self) -> DiffAnchor {
        let (side, line, sign) = match (self.old, self.new) {
            (None, Some(line)) => (DiffSide::New, line, '+'),
            (Some(line), None) => (DiffSide::Old, line, '-'),
            (Some(_), Some(line)) => (DiffSide::New, line, ' '),
            _ => unreachable!("a patch line always has at least one side"),
        };
        DiffAnchor {
            side,
            line,
            code: self.code.clone(),
            sign,
            hunk: self.hunk,
        }
    }
}

type Handler = Rc<dyn Fn(DiffAnchor, &mut Window, &mut App)>;

#[derive(Clone)]
pub(super) struct Actions {
    comment: Handler,
    read_only: bool,
    open: Option<Handler>,
}

impl Actions {
    pub(super) fn number(&self, view: Div, index: usize, line: &Line, theme: Theme) -> AnyElement {
        let Some(open) = self.open.clone() else {
            return view.into_any_element();
        };
        let anchor = line.anchor();
        list_action(view.id(("patch-open", index)), theme)
            .debug_selector(move || format!("patch-open-{index}"))
            .tooltip(tooltip(format_tt("diff.action.openLine", &[&anchor.line])))
            .on_click(move |_, window, cx| open(anchor.clone(), window, cx))
            .into_any_element()
    }

    pub(super) fn decorate(&self, cell: Div, index: usize, line: &Line, theme: Theme) -> Div {
        if self.read_only {
            return cell;
        }
        let anchor = line.anchor();
        let comment = self.comment.clone();
        cell.relative().group("diff-line").child(
            div()
                .absolute()
                .block_mouse_except_scroll()
                .left(px(2.))
                .top(px(2.))
                .debug_selector(move || format!("patch-comment-{index}"))
                .child(
                    icon_button(
                        ("comment", index),
                        "plus",
                        format_tt("diff.action.commentLine", &[&anchor.line]),
                        theme,
                    )
                    .size(11.)
                    .hit_size(16.)
                    .color(theme.accent)
                    .reveal_on_hover("diff-line")
                    .on_click(move |_, window, cx| {
                        cx.stop_propagation();
                        comment(anchor.clone(), window, cx)
                    }),
                ),
        )
    }
}

/// Inline slots for one file. Draft state, validation and mutations stay with the caller.
pub struct DiffAnnotations {
    actions: Actions,
    comments: Vec<(DiffAnchor, AnyElement)>,
    draft: Option<(DiffAnchor, AnyElement)>,
}

impl DiffAnnotations {
    /// Add a comment action to each visible line in the unified layout.
    pub fn new(comment: impl Fn(DiffAnchor, &mut Window, &mut App) + 'static) -> Self {
        Self {
            actions: Actions {
                comment: Rc::new(comment),
                read_only: false,
                open: None,
            },
            comments: Vec::new(),
            draft: None,
        }
    }

    /// Suppress new review drafts in read-only sessions without losing file navigation.
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.actions.read_only = disabled;
        self
    }

    /// Enable opening the file from a line number when the owner supports navigation.
    pub fn on_open(mut self, open: impl Fn(DiffAnchor, &mut Window, &mut App) + 'static) -> Self {
        self.actions.open = Some(Rc::new(open));
        self
    }

    /// Attach a comment or thread to the nearest matching visible line.
    pub fn with(mut self, anchor: DiffAnchor, comment: impl IntoElement) -> Self {
        self.comments.push((anchor, comment.into_any_element()));
        self
    }

    /// Keep an active editor visible even if its original line has disappeared.
    pub fn draft(mut self, anchor: DiffAnchor, editor: impl IntoElement) -> Self {
        self.draft = Some((anchor, editor.into_any_element()));
        self
    }
}

impl Diff {
    fn match_index(&self, anchor: &DiffAnchor) -> Option<usize> {
        self.lines
            .iter()
            .enumerate()
            .filter(|(_, line)| {
                line.code == anchor.code && (line.new.is_some() == (anchor.side == DiffSide::New))
            })
            .min_by_key(|(_, line)| {
                (
                    line.anchor().line.abs_diff(anchor.line),
                    line.hunk != anchor.hunk,
                )
            })
            .map(|(index, _)| index)
    }

    /// Reattach by side and code, preferring nearby lines and the original hunk on ties.
    pub fn locate(&self, anchor: &DiffAnchor) -> Option<DiffAnchor> {
        Some(self.lines[self.match_index(anchor)?].anchor())
    }

    /// Render a paged patch with variable-height annotations between virtualized line ranges.
    pub fn annotated_prefix(
        &self,
        id: impl Into<ElementId>,
        mode: DiffMode,
        theme: Theme,
        cx: &App,
        line_count: usize,
        annotations: DiffAnnotations,
    ) -> Stateful<Div> {
        let limit = self.line_count().min(line_count);
        let mut view = column().id(id).min_w_0().flex_none();
        if mode == DiffMode::Split && !self.creates_file() {
            if !annotations.comments.is_empty() || annotations.draft.is_some() {
                view = view.child(
                    div()
                        .border_b_1()
                        .border_color(theme.line)
                        .px(px(12.))
                        .py(px(4.))
                        .text_size(px(11.5))
                        .text_color(theme.muted)
                        .child(tt("diff.review.unifiedHint")),
                );
            }
            return view.child(self.body_prefix("split", mode, theme, cx, limit));
        }

        let mut slots: BTreeMap<usize, Vec<AnyElement>> = BTreeMap::new();
        if let Some((anchor, editor)) = annotations.draft {
            if let Some(index) = self.match_index(&anchor).filter(|&index| index < limit) {
                slots.entry(index + 1).or_default().push(editor);
            } else {
                view = view
                    .child(
                        div()
                            .bg(theme.raised)
                            .text_size(px(12.))
                            .text_color(theme.warn)
                            .px(px(12.))
                            .py(px(8.))
                            .child(format_tt(
                                "diff.review.lineChanged",
                                &[&anchor.line, &anchor.code.trim()],
                            )),
                    )
                    .child(editor);
            }
        }
        for (anchor, comment) in annotations.comments {
            if let Some(index) = self.match_index(&anchor).filter(|&index| index < limit) {
                slots.entry(index + 1).or_default().push(comment);
            }
        }

        slots.entry(limit).or_default();
        let mut start = 0;
        for (end, elements) in slots {
            if start < end {
                view = view.child(self.chunk(
                    ("patch-block", start),
                    mode,
                    theme,
                    cx,
                    start..end,
                    Some(annotations.actions.clone()),
                ));
            }
            view = view.children(elements);
            start = end;
        }
        view
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    #[test]
    fn anchor_uses_side_then_distance_and_original_hunk_for_repeated_lines() {
        let patch =
            Diff::parse("@@ -4,1 +5,1 @@\n-repeat\n+repeat\n@@ -8,1 +9,1 @@\n repeat\n").unwrap();
        let mut anchor = patch.lines[2].anchor();
        anchor.line = 7;
        assert_eq!(patch.locate(&anchor).unwrap().line, 9);
        anchor.line = 4;
        assert_eq!(patch.locate(&anchor).unwrap().line, 5);
        anchor.side = DiffSide::Old;
        assert_eq!(patch.locate(&anchor).unwrap().line, 4);
        anchor.code = "gone".into();
        assert!(patch.locate(&anchor).is_none());
    }

    #[gpui::test]
    fn comments_and_open_actions_follow_the_correct_line_across_inline_editors(
        cx: &mut gpui::TestAppContext,
    ) {
        struct Review {
            diff: Diff,
            read_only: bool,
            clicks: Rc<RefCell<Vec<(char, u32)>>>,
        }

        impl Render for Review {
            fn render(&mut self, _: &mut Window, cx: &mut gpui::Context<Self>) -> impl IntoElement {
                let comments = self.clicks.clone();
                let opens = comments.clone();
                let mut detached = self.diff.lines[0].anchor();
                detached.code = "missing".into();
                let slots = DiffAnnotations::new(move |a, _, _| {
                    comments.borrow_mut().push((a.sign, a.line))
                })
                .disabled(self.read_only)
                .on_open(move |a, _, _| opens.borrow_mut().push(('o', a.line)))
                .with(
                    self.diff.lines[0].anchor(),
                    div().h(px(30.)).debug_selector(|| "thread".into()),
                )
                .draft(detached, div().h(px(60.)).debug_selector(|| "draft".into()));
                self.diff.annotated_prefix(
                    "test-patch",
                    DiffMode::Unified,
                    Theme::dark(),
                    cx,
                    3,
                    slots,
                )
            }
        }

        let clicks = Rc::new(RefCell::new(Vec::new()));
        let state = clicks.clone();
        let (review, cx) = cx.add_window_view(move |_, _| Review {
            read_only: false,
            diff: Diff::parse("@@ -4,2 +8,2 @@\n-old\n+new\n same\n").unwrap(),
            clicks: state,
        });
        cx.simulate_resize(gpui::size(px(790.), px(600.)));
        cx.run_until_parked();
        let mut y = |selector| cx.debug_bounds(selector).unwrap().center().y;
        assert!(y("draft") < y("patch-comment-0"));
        assert!(y("patch-comment-0") < y("thread"));
        assert!(y("thread") < y("patch-comment-1"));
        for name in ["patch-comment-0", "patch-comment-1", "patch-open-2"] {
            let center = cx.debug_bounds(name).unwrap().center();
            cx.simulate_mouse_move(center, None, Default::default());
            cx.run_until_parked();
            cx.simulate_click(center, Default::default());
            cx.run_until_parked();
        }
        assert_eq!(*clicks.borrow(), [('-', 4), ('+', 8), ('o', 9)]);
        let comment = cx.debug_bounds("patch-comment-1").unwrap().center();
        review.update(cx, |view, cx| {
            view.read_only = true;
            cx.notify();
        });
        cx.run_until_parked();
        cx.simulate_mouse_move(comment, None, Default::default());
        cx.simulate_click(comment, Default::default());
        cx.run_until_parked();
        assert_eq!(*clicks.borrow(), [('-', 4), ('+', 8), ('o', 9)]);
        assert!(cx.debug_bounds("thread").is_some());
        let number = cx.debug_bounds("patch-open-0").unwrap().center();
        cx.simulate_click(number, Default::default());
        cx.run_until_parked();
        assert_eq!(clicks.borrow().last(), Some(&('o', 4)));
    }
}
