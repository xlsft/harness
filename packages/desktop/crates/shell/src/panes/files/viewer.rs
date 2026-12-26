use std::path::Path;

use gpui::{
    Context, Div, ListHorizontalSizingBehavior, SharedString, Window, div, prelude::*, px,
    uniform_list,
};
use harness_locales::tt;
use harness_ui::{Previews, Theme, column, copy_button, icon_button, mono, pane, row, tooltip};
use harness_wire::harness::agent::v1::{ReadFileRequest, ReadFileResponse};

use super::Files;

// Markdown lays out the entire document. Keep large files on the virtualized source list.
const MAX_MARKDOWN_BYTES: usize = 256 * 1024;
const MAX_MARKDOWN_LINES: usize = 5000;

fn can_preview(path: &str, file: &ReadFileResponse, lines: usize) -> bool {
    !file.is_binary
        && !file.too_large
        && !file.truncated
        && !file.text.is_empty()
        && file.text.len() <= MAX_MARKDOWN_BYTES
        && lines <= MAX_MARKDOWN_LINES
        && Path::new(path)
            .extension()
            .and_then(|ext| ext.to_str())
            .is_some_and(|ext| {
                ["md", "markdown", "mdx"]
                    .iter()
                    .any(|suffix| ext.eq_ignore_ascii_case(suffix))
            })
}

fn line_starts(text: &str) -> Vec<usize> {
    std::iter::once(0)
        .chain(text.match_indices('\n').map(|(offset, _)| offset + 1))
        .collect()
}

fn line<'a>(text: &'a str, starts: &[usize], index: usize) -> Option<&'a str> {
    let start = *starts.get(index)?;
    let end = starts.get(index + 1).copied().unwrap_or(text.len());
    Some(text.get(start..end)?.trim_end_matches(['\n', '\r']))
}

impl Files {
    pub(super) fn read(&mut self, path: String, cx: &mut Context<Self>) {
        if self.local().is_none() || self.selected.as_ref() == Some(&path) && self.content.loading()
        {
            return;
        }
        if self.selected.as_ref() != Some(&path) {
            self.nav.source = Default::default();
            self.nav.show_source = false;
            self.nav.highlight = None;
        }
        self.nav.invalid = false;
        let ctx = self.ctx.clone();
        let previous = self
            .content
            .take()
            .filter(|file| file.path == path && !file.etag.is_empty());
        self.lines.clear();
        self.selected = Some(path.clone());
        self.content.load_then(
            cx,
            |this| &mut this.content,
            async move {
                let response = ctx
                    .service
                    .read_file(ReadFileRequest {
                        if_none_match: previous
                            .as_ref()
                            .map(|file| file.etag.clone())
                            .unwrap_or_default(),
                        session_id: ctx.session_id,
                        path,
                        ..Default::default()
                    })
                    .await?;
                if response.not_modified {
                    previous.ok_or_else(|| tt("files.error.unavailable").to_owned())
                } else {
                    Ok(response)
                }
            },
            |this, _| {
                if let Some(data) = this.content.data().filter(|file| !file.is_binary) {
                    this.lines = line_starts(&data.text);
                    this.nav.show_lines(this.lines.len());
                }
            },
        );
    }

    pub(super) fn close(&mut self, cx: &mut Context<Self>) {
        self.content.clear();
        self.selected = None;
        self.lines.clear();
        self.show_tree = true;
        cx.notify();
    }

    pub(super) fn viewer(
        &self,
        path: &str,
        private: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let theme = Theme::current();

        let title = Path::new(path)
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_else(|| tt("files.error.unavailable"));
        let markdown = self
            .content
            .data()
            .is_some_and(|file| can_preview(path, file, self.lines.len()));
        let toolbar = pane::toolbar()
            .child(
                div()
                    .id("filename")
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .tooltip(tooltip(if private {
                        title.to_owned()
                    } else {
                        path.to_owned()
                    }))
                    .child(title.to_owned()),
            )
            .when(markdown, |bar| {
                bar.child(
                    icon_button("source", "code", tt("files.viewer.source"))
                        .selected(self.nav.show_source)
                        .on_click(cx.listener(|this, _, _, cx| {
                            this.nav.show_source = !this.nav.show_source;
                            cx.notify();
                        })),
                )
            })
            .child(self.actions(path, false, false, cx))
            .when(!private, |bar| {
                let path = path.to_owned();
                bar.child(copy_button(
                    "copy-path",
                    "copy",
                    tt("common.action.copyPath"),
                    move || path.clone(),
                ))
            })
            .child(
                icon_button("close-file", "x", tt("files.viewer.close"))
                    .on_click(cx.listener(|this, _, _, cx| this.close(cx))),
            );
        let view = column()
            .flex_1()
            .min_h_0()
            .min_w_0()
            .border_t_1()
            .border_color(theme.line)
            .child(toolbar);
        if let Some(error) = self.content.error() {
            let path = path.to_owned();
            return view.child(pane::retry(
                if private {
                    tt("files.error.unavailable").to_owned()
                } else {
                    error.to_owned()
                },
                cx.listener(move |this, _, _, cx| this.read(path.clone(), cx)),
            ));
        }
        let Some(file) = self.content.data() else {
            return view.child(pane::loading());
        };
        if file.too_large {
            return view.child(pane::empty("file", tt("files.viewer.tooLarge"), ""));
        }
        if !file.data.is_empty() && file.mime.starts_with("image/") {
            return view.child(
                pane::body("file-preview").child(
                    Previews::for_revision(self.content.revision())
                        .render(0, &file.mime, &file.data, window, cx),
                ),
            );
        }
        if file.is_binary {
            return view.child(pane::empty(
                "file",
                tt("files.viewer.unsupported"),
                file.mime.clone(),
            ));
        }
        if file.text.is_empty() {
            return view.child(pane::empty("file", tt("files.viewer.empty"), ""));
        }
        if markdown && !self.nav.show_source {
            return view.child(
                pane::body(SharedString::from(format!("markdown-{path}")))
                    .child(harness_markdown::blocks("file-markdown", &file.text)),
            );
        }
        let font = mono(cx);
        let key = SharedString::from(format!("file-source-{path}"));
        let source = uniform_list(
            key,
            self.lines.len(),
            cx.processor(move |this, range: std::ops::Range<usize>, _, _| {
                let Some(file) = this.content.data() else {
                    return Vec::new();
                };
                range
                    .filter_map(|index| {
                        let text = line(&file.text, &this.lines, index)?;
                        Some(
                            row()
                                .h(px(20.))
                                .when(
                                    this.nav
                                        .highlight
                                        .as_ref()
                                        .is_some_and(|range| range.contains(&(index + 1))),
                                    |row| {
                                        row.bg(theme.raised).border_l_2().border_color(theme.accent)
                                    },
                                )
                                .font_family(font)
                                .text_size(px(12.))
                                .whitespace_nowrap()
                                .child(
                                    div()
                                        .flex_none()
                                        .w(px(64.))
                                        .pr(px(10.))
                                        .text_right()
                                        .text_color(theme.dimmed)
                                        .child((index + 1).to_string()),
                                )
                                .child(
                                    div()
                                        .flex_none()
                                        .pr(px(12.))
                                        .child(text.replace('\t', "    ")),
                                ),
                        )
                    })
                    .collect()
            }),
        )
        .track_scroll(self.nav.source.clone())
        .with_horizontal_sizing_behavior(ListHorizontalSizingBehavior::Unconstrained)
        .flex_1()
        .min_h_0();
        view.when(file.truncated, |view| {
            view.child(pane::section(tt("files.viewer.truncated")).text_color(theme.warn))
        })
        .child(source)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_complete_bounded_markdown_gets_a_preview() {
        let mut file = ReadFileResponse {
            text: "# Title".into(),
            ..Default::default()
        };
        for path in ["README.MD", "notes.markdown", "doc.mdx"] {
            assert!(can_preview(path, &file, 1));
        }
        assert!(!can_preview("notes.md.txt", &file, 1));
        assert!(!can_preview("notes.md", &file, MAX_MARKDOWN_LINES + 1));
        file.is_binary = true;
        assert!(!can_preview("notes.md", &file, 1));
        file.is_binary = false;
        file.truncated = true;
        assert!(!can_preview("notes.md", &file, 1));
        file.truncated = false;
        file.text = "x".repeat(MAX_MARKDOWN_BYTES + 1);
        assert!(!can_preview("notes.md", &file, 1));
    }

    #[test]
    fn source_rows_preserve_empty_lines_and_unicode_boundaries() {
        let text = "αβ\r\n\n📁\n";
        let starts = line_starts(text);
        assert_eq!(starts.len(), 4);
        assert_eq!(line(text, &starts, 0), Some("αβ"));
        assert_eq!(line(text, &starts, 1), Some(""));
        assert_eq!(line(text, &starts, 2), Some("📁"));
        assert_eq!(line(text, &starts, 3), Some(""));
        assert_eq!(line(text, &starts, 4), None);
    }
}
