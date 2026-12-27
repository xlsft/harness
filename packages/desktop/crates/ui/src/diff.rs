//! Numbered patches shared by transcript cards and the changes pane.

mod annotations;

pub use annotations::{DiffAnchor, DiffAnnotations, DiffSide};

use std::{fmt, ops::Range, rc::Rc};

use gpui::{
    App, AvailableSpace, Bounds, Div, ElementId, KeyDownEvent, ListHorizontalSizingBehavior,
    Pixels, SharedString, Stateful, Window, canvas, div, prelude::*, px, size, uniform_list,
};
use harness_locales::tt;

use crate::{Theme, column, icon, mono, pane, panel, row, tooltip};

const LINE_HEIGHT: f32 = 20.4;
const INLINE_HEIGHT: f32 = 320.;

/// Layout of a patch. Newly created files always use the single-column view.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum DiffMode {
    #[default]
    Unified,
    Split,
}

impl DiffMode {
    /// Render the shared mode selector inside the owning toolbar.
    pub fn tabs(self, select: impl Fn(Self, &mut Window, &mut App) + 'static) -> Div {
        let select = Rc::new(select);
        let keys = select.clone();
        row()
            .gap(px(2.))
            .on_key_down(move |event: &KeyDownEvent, window, cx| {
                if event.keystroke.modifiers.modified() {
                    return;
                }
                let next = match event.keystroke.key.as_str() {
                    "home" => Self::Unified,
                    "end" => Self::Split,
                    "left" | "right" if self == Self::Unified => Self::Split,
                    "left" | "right" => Self::Unified,
                    _ => return,
                };
                keys(next, window, cx);
                cx.stop_propagation();
            })
            .children(
                [
                    (Self::Unified, "diff-unified", tt("diff.layout.unified")),
                    (Self::Split, "diff-split", tt("diff.layout.split")),
                ]
                .map(|(mode, id, label)| {
                    let select = select.clone();
                    pane::tab(id, label, mode == self)
                        .debug_selector(move || id.into())
                        .h(px(26.))
                        .on_click(move |_, window, cx| select(mode, window, cx))
                }),
            )
    }
}

/// Show additions and deletions even when only file totals are available.
pub fn diff_stats(add: usize, del: usize) -> Div {
    let theme = Theme::current();

    row()
        .flex_none()
        .gap(px(9.))
        .text_size(px(11.))
        .child(div().text_color(theme.ok).child(format!("+{add}")))
        .child(div().text_color(theme.bad).child(format!("−{del}")))
}

struct Line {
    hunk: usize,
    header: Option<String>,
    old: Option<u32>,
    new: Option<u32>,
    code: SharedString,
}

impl Line {
    fn marker(&self) -> &'static str {
        match (self.old, self.new) {
            (None, _) => "+",
            (_, None) => "-",
            _ => " ",
        }
    }

    fn cell(
        &self,
        side: Option<usize>,
        actions: Option<&annotations::Actions>,
        line_index: usize,
    ) -> Div {
        let theme = Theme::current();

        let marker = self.marker();
        let color = match marker {
            "+" => theme.ok,
            "-" => theme.bad,
            _ => theme.muted,
        };
        let mut cell = row().h(px(LINE_HEIGHT)).when(marker != " ", |view| {
            view.bg(gpui::Rgba { a: 0.12, ..color })
        });
        for (index, number) in [self.old, self.new].into_iter().enumerate() {
            if side.is_some_and(|s| s != index) {
                continue;
            }
            let gutter = div()
                .flex_none()
                .w(px(if side.is_none() { 38. } else { 36. }))
                .pr(px(if side.is_none() && index == 0 {
                    6.
                } else {
                    10.
                }))
                .text_right()
                .text_color(theme.dimmed)
                .when_some(number, |view, n| view.child(n.to_string()));
            cell = if let Some(actions) = actions
                && (index == 1) == self.new.is_some()
            {
                cell.child(actions.number(gutter, line_index, self))
            } else {
                cell.child(gutter)
            };
        }
        cell.when(side.is_none(), |view| {
            view.child(
                div()
                    .flex_none()
                    .w(px(14.))
                    .text_color(color)
                    .child(if marker == "-" { "−" } else { marker }),
            )
        })
        .text_color(if marker == " " {
            theme.text
        } else {
            theme.strong
        })
        .child(self.code.clone())
        .when_some(actions, |cell, actions| {
            actions.decorate(cell, line_index, self)
        })
    }
}

fn code_style(view: Div, cx: &App) -> Div {
    view.font_family(mono(cx))
        .text_size(px(12.))
        .line_height(px(LINE_HEIGHT))
        .whitespace_nowrap()
}

/// Render an isolated review line with the same gutters and markers as its patch.
pub fn diff_line(line: u32, sign: char, code: &str, cx: &App) -> Div {
    let source = Line {
        hunk: 0,
        header: None,
        old: (sign != '+').then_some(line),
        new: (sign != '-').then_some(line),
        code: code.to_owned().into(),
    };
    code_style(source.cell(None, None, 0), cx).overflow_hidden()
}

/// A numbered presentation of one file's changes.
#[derive(Clone)]
pub struct Diff {
    lines: Rc<[Line]>,
}

impl fmt::Display for Diff {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        for line in self.lines.iter() {
            if let Some(header) = &line.header {
                writeln!(f, "{header}")?;
            }
            writeln!(f, "{}{}", line.marker(), line.code)?;
        }
        Ok(())
    }
}

impl Diff {
    /// Read unified hunks without accepting partial output truncated by the transcript.
    pub fn parse(patch: &str) -> Option<Self> {
        if patch.ends_with('…') {
            return None;
        }
        let mut lines = Vec::new();
        let mut source = patch.split_terminator('\n').peekable();
        while let Some(header) = source.next() {
            let (ranges, _) = header.strip_prefix("@@ -")?.split_once(" @@")?;
            let (old, new) = ranges.split_once(" +")?;
            let range = |s: &str| {
                let (start, count) = s.split_once(',').unwrap_or((s, "1"));
                Some((start.parse().ok()?, count.parse().ok()?))
            };
            let content = std::iter::from_fn(|| source.next_if(|line| !line.starts_with("@@ ")));
            Self::append(
                &mut lines,
                range(old)?,
                range(new)?,
                header.to_owned(),
                content,
            )?;
        }
        (!lines.is_empty()).then(|| Self {
            lines: lines.into(),
        })
    }

    /// Project file changes directly from ordered ranges, source lines and optional context.
    pub fn from_hunks<'a>(
        hunks: impl IntoIterator<Item = (i32, i32, i32, i32, &'a [String], &'a str)>,
    ) -> Option<Self> {
        let mut lines = Vec::new();
        for (old, removed, new, added, source, context) in hunks {
            let mut header = format!("@@ -{old},{removed} +{new},{added} @@");
            if !context.is_empty() {
                header.push(' ');
                header.push_str(context);
            }
            Self::append(
                &mut lines,
                (old.try_into().ok()?, removed.try_into().ok()?),
                (new.try_into().ok()?, added.try_into().ok()?),
                header,
                source.iter().map(String::as_str),
            )?;
        }
        (!lines.is_empty()).then(|| Self {
            lines: lines.into(),
        })
    }

    fn append<'a>(
        lines: &mut Vec<Line>,
        (old, removed): (u32, u32),
        (new, added): (u32, u32),
        header: String,
        source: impl Iterator<Item = &'a str>,
    ) -> Option<()> {
        if header.contains('\n') {
            return None;
        }
        let mut left = old..old.checked_add(removed)?;
        let mut right = new..new.checked_add(added)?;
        let hunk = lines.last().map_or(0, |line| line.hunk + 1);
        let mut header = Some(header);
        for raw in source {
            if raw.contains('\n') {
                return None;
            }
            let (old, new) = match raw.as_bytes().first()? {
                b'+' => (None, Some(right.next()?)),
                b'-' => (Some(left.next()?), None),
                b' ' => (Some(left.next()?), Some(right.next()?)),
                _ => return None,
            };
            lines.push(Line {
                hunk,
                header: header.take(),
                old,
                new,
                code: raw[1..].to_owned().into(),
            });
        }
        (header.is_none() && left.is_empty() && right.is_empty()).then_some(())
    }

    fn creates_file(&self) -> bool {
        self.lines.iter().all(|line| line.old.is_none())
    }

    /// Display the counts of added and deleted lines in this patch.
    pub fn stats(&self) -> Div {
        diff_stats(
            self.lines.iter().filter(|l| l.old.is_none()).count(),
            self.lines.iter().filter(|l| l.new.is_none()).count(),
        )
    }

    fn pairs(&self, limit: usize) -> Vec<[Option<usize>; 2]> {
        let mut rows = Vec::new();
        let mut next = [0; 2];
        for (i, line) in self.lines.iter().take(limit).enumerate() {
            if line.header.is_some() || (line.old.is_some() && line.new.is_some()) {
                next = [rows.len(); 2];
            }
            for (side, number) in [line.old, line.new].iter().enumerate() {
                if number.is_none() {
                    continue;
                }
                if next[side] == rows.len() {
                    rows.push([None; 2]);
                }
                rows[next[side]][side] = Some(i);
                next[side] += 1;
            }
        }
        rows
    }

    /// Count raw lines, before aligning sides and excluding hunk headers.
    pub fn line_count(&self) -> usize {
        self.lines.len()
    }

    /// Render only patch lines beneath the owner's file controls.
    pub fn body(&self, id: impl Into<ElementId>, mode: DiffMode, cx: &App) -> Stateful<Div> {
        self.body_prefix(id, mode, cx, self.line_count())
    }

    /// Limit display to the first raw lines while keeping the complete patch available for copying.
    pub fn body_prefix(
        &self,
        id: impl Into<ElementId>,
        mode: DiffMode,
        cx: &App,
        line_count: usize,
    ) -> Stateful<Div> {
        let limit = self.line_count().min(line_count);
        self.chunk(id, mode, cx, 0..limit, None)
    }

    fn chunk(
        &self,
        id: impl Into<ElementId>,
        mode: DiffMode,
        cx: &App,
        range: Range<usize>,
        actions: Option<annotations::Actions>,
    ) -> Stateful<Div> {
        let theme = Theme::current();

        let start = range.start;
        let limit = range.len();
        let pairs = (mode == DiffMode::Split && !self.creates_file()).then(|| self.pairs(limit));
        let count = pairs.as_ref().map_or(limit, Vec::len);
        let lines = self.lines.clone();
        let widest = (0..count).max_by_key(|&index| match &pairs {
            None => lines[start + index].code.len(),
            Some(rows) => rows[index]
                .iter()
                .flatten()
                .map(|&i| lines[i].code.len())
                .max()
                .unwrap_or(0),
        });
        let render = move |index: usize| {
            let Some(rows) = &pairs else {
                let index = index + start;
                let line = &lines[index];
                return line
                    .cell(None, actions.as_ref(), index)
                    .when(index > 0 && line.header.is_some(), |view| {
                        view.border_t_1().border_color(theme.line)
                    });
            };
            let pair = rows[index];
            row()
                .h(px(LINE_HEIGHT))
                .when(
                    index > 0 && pair.iter().flatten().any(|&i| lines[i].header.is_some()),
                    |view| view.border_t_1().border_color(theme.line),
                )
                .children(pair.into_iter().enumerate().map(|(side, cell)| {
                    cell.map_or_else(
                        || div().bg(theme.hover).h_full(),
                        |i| lines[i].cell(Some(side), None, i),
                    )
                    .flex_1()
                    .overflow_hidden()
                    .when(side == 0, |view| view.border_r_1().border_color(theme.line))
                }))
        };
        code_style(div(), cx)
            .id(id)
            .h(px(count as f32 * LINE_HEIGHT))
            .flex_none()
            .min_w_0()
            .overflow_hidden()
            .bg(theme.surface)
            .child(patch_viewport(count, widest, render))
    }

    /// Render a bounded tool card with its own persistent layout choice.
    pub fn inline(
        self,
        id: impl Into<ElementId>,
        title: impl Into<SharedString>,
    ) -> impl IntoElement {
        Inline {
            diff: self,
            id: id.into(),
            title: title.into(),
        }
    }
}

fn visible_rows(count: usize, bounds: Bounds<Pixels>, mask: Bounds<Pixels>) -> Range<usize> {
    let visible = bounds.intersect(&mask);
    if visible.is_empty() {
        return 0..0;
    }
    let first = ((visible.top() - bounds.top()) / px(LINE_HEIGHT)).floor() as usize;
    let end = ((visible.bottom() - bounds.top()) / px(LINE_HEIGHT)).ceil() as usize;
    first..end.min(count)
}

// A GPUI uniform list virtualizes against its own bounds. Full-height file patches
// also need the ancestor's clip, while capped tool cards own their vertical scroll.
fn patch_viewport(
    count: usize,
    widest: Option<usize>,
    render: impl Fn(usize) -> Div + 'static,
) -> impl IntoElement {
    canvas(
        move |mut bounds, window, cx| {
            let widest = widest?;
            let rows = visible_rows(count, bounds, window.content_mask().bounds);
            if rows.is_empty() {
                return None;
            }
            let mut list = if bounds.size.height + px(1.) < px(LINE_HEIGHT) * count {
                uniform_list("patch-lines", count, move |range, _, _| {
                    range.map(&render).collect()
                })
                .with_width_from_item(Some(widest))
                .with_horizontal_sizing_behavior(ListHorizontalSizingBehavior::Unconstrained)
                .size_full()
                .into_any_element()
            } else {
                // Measure one line independently so scrolling cannot shrink the horizontal extent.
                let measured = render(widest).into_any_element().layout_as_root(
                    size(AvailableSpace::MinContent, AvailableSpace::MinContent),
                    window,
                    cx,
                );
                bounds.origin.y += px(LINE_HEIGHT) * rows.start;
                bounds.size.height = px(LINE_HEIGHT) * rows.len();
                div()
                    .id("patch-lines")
                    .size_full()
                    .overflow_x_scroll()
                    .child(
                        column()
                            .w(bounds.size.width.max(measured.width))
                            .flex_none()
                            .children(rows.map(render)),
                    )
                    .into_any_element()
            };
            list.prepaint_as_root(bounds.origin, bounds.size.into(), window, cx);
            Some(list)
        },
        |_, list, window, cx| {
            if let Some(mut list) = list {
                list.paint(window, cx);
            }
        },
    )
    .size_full()
}

#[derive(IntoElement)]
struct Inline {
    diff: Diff,
    id: ElementId,
    title: SharedString,
}

impl RenderOnce for Inline {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = Theme::current();

        let state = window.with_element_namespace(self.id.clone(), |window| {
            window.use_keyed_state("diff-mode", cx, |_, _| DiffMode::Unified)
        });
        let mode = *state.read(cx);
        let header = row()
            .min_w_0()
            .gap(px(9.))
            .py(px(7.))
            .pl(px(12.))
            .pr(px(8.))
            .border_b_1()
            .border_color(theme.line)
            .text_size(px(12.5))
            .child(icon("edit", 14., theme.muted))
            .child(
                div()
                    .id("patch-title")
                    .min_w_0()
                    .flex_1()
                    .truncate()
                    .tooltip(tooltip(self.title.clone()))
                    .text_color(theme.strong)
                    .child(self.title),
            )
            .child(self.diff.stats())
            .when(!self.diff.creates_file(), |view| {
                view.child(mode.tabs(move |mode, _, cx| {
                    state.update(cx, |current, cx| {
                        *current = mode;
                        cx.notify();
                    });
                }))
            });
        panel()
            .id(self.id)
            .min_w_0()
            .overflow_hidden()
            .child(header)
            .child(
                self.diff
                    .body("patch-body", mode, cx)
                    .debug_selector(|| "inline-patch".into())
                    .max_h(px(INLINE_HEIGHT)),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn long_patches_limit_rows_to_the_parent_viewport() {
        let bounds =
            |y, height| Bounds::new(gpui::point(px(0.), px(y)), gpui::size(px(400.), px(height)));
        let patch = bounds(-2041., LINE_HEIGHT * 1000.);
        assert_eq!(visible_rows(1000, patch, bounds(0., 610.)), 100..130);
        assert_eq!(visible_rows(1000, patch, bounds(18350., 610.)), 999..1000);
        assert!(visible_rows(1000, patch, bounds(19000., 610.)).is_empty());
    }

    #[gpui::test]
    fn a_full_height_patch_only_constructs_visible_rows_and_a_width_sample(
        cx: &mut gpui::TestAppContext,
    ) {
        struct Example(Rc<std::cell::RefCell<Vec<usize>>>);

        impl Render for Example {
            fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
                let rendered = self.0.clone();
                rendered.borrow_mut().clear();
                div().w_full().h(px(204.)).overflow_hidden().child(
                    div()
                        .h(px(LINE_HEIGHT) * 1000usize)
                        .flex_none()
                        .child(patch_viewport(1000, Some(999), move |index| {
                            rendered.borrow_mut().push(index);
                            div().h(px(LINE_HEIGHT))
                        })),
                )
            }
        }

        let rendered = Rc::new(std::cell::RefCell::new(Vec::new()));
        let (_, cx) = cx.add_window_view(|_, _| Example(rendered.clone()));
        cx.simulate_resize(size(px(790.), px(600.)));
        cx.run_until_parked();
        assert_eq!(*rendered.borrow(), [999, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
    }

    #[gpui::test]
    fn toggling_the_inline_patch_reflows_its_capped_viewport(cx: &mut gpui::TestAppContext) {
        struct Example(Diff);

        impl Render for Example {
            fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
                self.0.clone().inline("example", "Edit note.md")
            }
        }

        let patch = format!(
            "@@ -1,10 +1,10 @@\n{}{}",
            "-old\n".repeat(10),
            "+new\n".repeat(10)
        );
        let (_, cx) = cx.add_window_view(|_, _| Example(Diff::parse(&patch).unwrap()));
        cx.simulate_resize(gpui::size(px(790.), px(600.)));
        cx.run_until_parked();
        assert_eq!(
            cx.debug_bounds("inline-patch").unwrap().size.height,
            px(320.)
        );
        for (tab, height) in [("diff-split", 204.), ("diff-unified", 320.)] {
            let center = cx.debug_bounds(tab).unwrap().center();
            cx.simulate_mouse_move(center, None, Default::default());
            cx.simulate_click(center, Default::default());
            cx.run_until_parked();
            assert_eq!(
                cx.debug_bounds("inline-patch").unwrap().size.height,
                px(height)
            );
        }
        for (key, height) in [("right", 204.), ("home", 320.)] {
            cx.simulate_keystrokes(key);
            cx.run_until_parked();
            assert_eq!(
                cx.debug_bounds("inline-patch").unwrap().size.height,
                px(height)
            );
        }
    }

    #[test]
    fn numbered_lines_agree_for_file_and_transcript_inputs() {
        let lines = [" same", "-old", "+new", "+extra"].map(String::from);
        let file = Diff::from_hunks([(4, 2, 8, 3, lines.as_slice(), "fn read()")]).unwrap();
        let patch = "@@ -4,2 +8,3 @@ fn read()\n same\n-old\n+new\n+extra\n";
        assert_eq!(file.to_string(), patch);
        for diff in [file, Diff::parse(patch).unwrap()] {
            assert_eq!(
                diff.lines
                    .iter()
                    .map(|line| (line.old, line.new))
                    .collect::<Vec<_>>(),
                [
                    (Some(4), Some(8)),
                    (Some(5), None),
                    (None, Some(9)),
                    (None, Some(10))
                ]
            );
            assert!(!diff.creates_file());
            assert_eq!(
                diff.pairs(diff.line_count()),
                [[Some(0), Some(0)], [Some(1), Some(2)], [None, Some(3)]]
            );
        }
    }

    #[test]
    fn split_layout_does_not_pair_across_context_lines_or_hunks() {
        let diff = Diff::parse("@@ -1,2 +1,2 @@\n-a\n b\n+c\n@@ -5 +7,0 @@\n-d\n").unwrap();
        assert_eq!(
            diff.pairs(diff.line_count()),
            [
                [Some(0), None],
                [Some(1), Some(1)],
                [None, Some(2)],
                [Some(3), None],
            ]
        );
    }

    #[test]
    fn clipping_a_replacement_keeps_the_full_patch_available() {
        let patch = "@@ -1,2 +1,2 @@\n-a\n-b\n+A\n+B\n";
        let diff = Diff::parse(patch).unwrap();
        assert_eq!(diff.line_count(), 4);
        assert_eq!(diff.pairs(3), [[Some(0), Some(2)], [Some(1), None]]);
        assert_eq!(diff.to_string(), patch);
    }

    #[test]
    fn new_files_do_not_need_a_second_column() {
        let diff = Diff::parse("@@ -0,0 +1,2 @@\n+αβγ\n+\n").unwrap();
        assert!(diff.creates_file());
        assert_eq!(diff.lines[0].code.as_ref(), "αβγ");
        assert_eq!(diff.lines[1].code.as_ref(), "");
    }

    #[test]
    fn malformed_or_truncated_changes_do_not_render_as_complete_patches() {
        for patch in [
            "",
            "plain output",
            "@@ -4 +5 @@\n+only\n",
            "@@ -4 +5 @@\n-removed\n+truncated…",
            "@@ -1 +1 @@\n?invalid",
            "@@ -4294967295 +1 @@\n line\n",
        ] {
            assert!(Diff::parse(patch).is_none(), "{patch}");
        }
        let invalid = ["-old".to_owned(), "+new\n+forged".to_owned()];
        assert!(Diff::from_hunks([(1, 1, 1, 1, invalid.as_slice(), "")]).is_none());
    }
}
