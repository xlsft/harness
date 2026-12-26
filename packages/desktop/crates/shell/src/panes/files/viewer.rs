use std::path::Path;

use gpui::{
    Context, Div, ListHorizontalSizingBehavior, SharedString, Window, div, prelude::*, px,
    uniform_list,
};
use harness_locales::tt;
use harness_ui::{Previews, Theme, column, copy_button, icon_button, mono, pane, row, tooltip};
use harness_wire::harness::agent::v1::ReadFileRequest;

use super::Files;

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
        theme: Theme,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let title = Path::new(path)
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or_else(|| tt("files.error.unavailable"));
        let toolbar = pane::toolbar(theme)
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
            .child(self.actions(path, false, false, theme, cx))
            .when(!private, |bar| {
                let path = path.to_owned();
                bar.child(copy_button(
                    "copy-path",
                    "copy",
                    tt("common.action.copyPath"),
                    theme,
                    move || path.clone(),
                ))
            })
            .child(
                icon_button("close-file", "x", tt("files.viewer.close"), theme)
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
                theme,
                cx.listener(move |this, _, _, cx| this.read(path.clone(), cx)),
            ));
        }
        let Some(file) = self.content.data() else {
            return view.child(pane::loading(theme));
        };
        if file.too_large {
            return view.child(pane::empty("file", tt("files.viewer.tooLarge"), "", theme));
        }
        if !file.data.is_empty() && file.mime.starts_with("image/") {
            return view.child(
                pane::body("file-preview", theme).child(
                    Previews::default().render(0, &file.mime, &file.data, theme, window, cx),
                ),
            );
        }
        if file.is_binary {
            return view.child(pane::empty(
                "file",
                tt("files.viewer.unsupported"),
                file.mime.clone(),
                theme,
            ));
        }
        if file.text.is_empty() {
            return view.child(pane::empty("file", tt("files.viewer.empty"), "", theme));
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
            view.child(pane::section(tt("files.viewer.truncated"), theme).text_color(theme.warn))
        })
        .child(source)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
