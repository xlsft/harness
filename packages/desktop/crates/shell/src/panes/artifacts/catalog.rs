use chrono::{DateTime, Utc};
use gpui::{Context, Div, ObjectFit, Rgba, SharedString, div, img, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, icon, icon_button, list_action, pane, row, tooltip};
use harness_wire::harness::library::v1::{
    Artifact, ArtifactKind, ArtifactVisibility, GetArtifactRequest, list_artifacts_request::Filter,
};

use super::{Gallery, file_label};

pub(crate) fn appearance(kind: ArtifactKind, theme: Theme) -> (&'static str, &'static str, Rgba) {
    match kind {
        ArtifactKind::Page => (tt("artifacts.kind.page"), "page", theme.accent),
        ArtifactKind::Markdown => (tt("common.label.document"), "doc", theme.ok),
        ArtifactKind::Text => (tt("artifacts.kind.text"), "file", theme.muted),
        ArtifactKind::Image => (tt("artifacts.kind.image"), "image", theme.violet),
        ArtifactKind::Pdf => ("PDF", "slides", theme.bad),
        ArtifactKind::File | ArtifactKind::Unspecified => {
            (tt("artifacts.kind.file"), "file", theme.muted)
        }
    }
}

pub(super) fn time_ago(timestamp: &str) -> String {
    DateTime::parse_from_rfc3339(timestamp)
        .map(|time| match (Utc::now() - time.to_utc()).num_seconds() {
            ..60 => tt("common.time.justNow").to_owned(),
            seconds @ 60..3600 => format_tt("common.time.minutesAgo", &[&(seconds / 60)]),
            seconds @ 3600..86400 => format_tt("common.time.hoursAgo", &[&(seconds / 3600)]),
            86400..172800 => tt("common.time.yesterday").to_owned(),
            seconds @ 172800..2592000 => format_tt("common.time.daysAgo", &[&(seconds / 86400)]),
            _ => time.date_naive().to_string(),
        })
        .unwrap_or_default()
}

pub(super) fn author(item: &Artifact) -> Option<&str> {
    if item.mine {
        return None;
    }
    Some(if item.owner_name.is_empty() {
        tt("artifacts.author.unknown")
    } else {
        &item.owner_name
    })
}

fn updated(item: &Artifact) -> String {
    let elapsed = time_ago(&item.updated_at);
    match author(item) {
        None => elapsed,
        Some(name) if elapsed.is_empty() => name.to_owned(),
        Some(name) => format!("{name} · {elapsed}"),
    }
}

pub(super) struct Grid {
    pub(super) columns: u16,
    pub(super) gap: f32,
    pub(super) cell: f32,
}

impl Grid {
    pub(super) fn presets(width: f32) -> Self {
        let columns = if width >= 896. {
            6
        } else if width >= 512. {
            3
        } else {
            2
        };
        Self::new(width, columns, if width >= 1024. { 20. } else { 14. })
    }

    fn cards(width: f32) -> Self {
        let columns = if width >= 896. {
            3
        } else if width >= 576. {
            2
        } else {
            1
        };
        Self::new(width, columns, 14.)
    }

    fn new(width: f32, columns: u16, gap: f32) -> Self {
        Self {
            columns,
            gap,
            cell: ((width + gap) / f32::from(columns) - gap).max(0.),
        }
    }
}

impl Gallery {
    pub(super) fn gallery(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let global = self.ctx.session_id.is_empty();
        let frame = pane::frame(theme).children(self.feedback(theme));
        if self.busy() {
            return frame.child(pane::loading(theme));
        }
        let mut body = pane::body("artifacts", theme).gap(px(12.));
        if global {
            let gallery = cx.weak_entity();
            body = body
                .child(
                    column()
                        .flex_none()
                        .gap(px(12.))
                        .min_w_0()
                        .on_children_prepainted(move |bounds, _, cx| {
                            if let Some(first) = bounds.first() {
                                let width = f32::from(first.size.width).floor();
                                let _ = gallery.update(cx, |gallery, cx| {
                                    if width > 0. && gallery.width != width {
                                        gallery.width = width;
                                        cx.notify();
                                    }
                                });
                            }
                        })
                        .child(pane::section(tt("artifacts.presets.title"), theme).w_full())
                        .child(self.presets(theme, cx)),
                )
                .child(self.filters(theme, cx));
        }
        if let Some(error) = self.catalog.error() {
            return frame.child(body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            )));
        }
        let Some(data) = self.catalog.data() else {
            return frame.child(body.child(pane::loading(theme)));
        };
        if data.artifacts.is_empty() {
            let message = if !global {
                tt("artifacts.catalog.sessionEmpty")
            } else if self.request.filter() != Filter::All || !self.request.query.is_empty() {
                tt("common.filter.empty")
            } else {
                tt("artifacts.catalog.emptyHint")
            };
            return frame.child(body.child(pane::empty("copy", message, "", theme)));
        }
        let cards = Grid::cards(self.width);
        let preview_height = (cards.cell - 2.) * 0.5;
        let mut items = div().flex_none().min_w_0();
        items = if self.grid {
            items.grid().grid_cols(cards.columns).gap(px(cards.gap))
        } else {
            items.flex().flex_col()
        };
        for item in &data.artifacts {
            let (label, glyph, color) = appearance(item.kind(), theme);
            let grid = self.grid;
            let id = item.id.clone();
            let shared = matches!(
                item.visibility(),
                ArtifactVisibility::Shared | ArtifactVisibility::Public
            );
            let preview = row()
                .justify_center()
                .bg(Rgba { a: 0.1, ..color })
                .when(grid, |view| {
                    view.h(px(preview_height.max(1.)))
                        .w_full()
                        .border_b_1()
                        .border_color(theme.line)
                })
                .when(!grid, |view| view.size(px(32.)).flex_none())
                .overflow_hidden()
                .child(match self.thumbnails.get(&item.id) {
                    Some(image) => img(image)
                        .size_full()
                        .object_fit(ObjectFit::Cover)
                        .into_any_element(),
                    None => icon(glyph, if grid { 34. } else { 16. }, color).into_any_element(),
                });
            let caption = row()
                .min_w_0()
                .flex_1()
                .gap(px(8.))
                .when(grid, |view| view.w_full().pl(px(14.)).py(px(12.)))
                .pr(px(if !grid && self.thumbnails.failed(&item.id) {
                    76.
                } else {
                    44.
                }))
                .child(
                    column()
                        .min_w_0()
                        .flex_1()
                        .gap(px(2.))
                        .child(
                            div()
                                .truncate()
                                .text_size(px(13.))
                                .text_color(theme.strong)
                                .child(item.title.clone()),
                        )
                        .when(grid || !global, |view| {
                            view.child(
                                div()
                                    .truncate()
                                    .text_size(px(11.5))
                                    .text_color(theme.muted)
                                    .child(if grid {
                                        format!("{label} · {}", updated(item))
                                    } else {
                                        updated(item)
                                    }),
                            )
                        }),
                )
                .when(!grid && global && self.width >= 512., |view| {
                    view.child(
                        div()
                            .w(px(70.))
                            .flex_none()
                            .truncate()
                            .text_size(px(11.5))
                            .text_color(theme.muted)
                            .children(file_label(item.current.as_ref(), false)),
                    )
                })
                .when(!grid && global && self.width >= 672., |view| {
                    view.child(
                        div()
                            .w(px(150.))
                            .flex_none()
                            .truncate()
                            .text_size(px(11.5))
                            .text_color(theme.muted)
                            .child(updated(item)),
                    )
                })
                .when(shared, |view| {
                    view.child(icon("globe-share", 14., theme.text))
                });
            let card = div()
                .flex()
                .id(SharedString::from(id.clone()))
                .overflow_hidden()
                .tooltip(tooltip(item.title.clone()))
                .border_color(theme.line)
                .when(grid, |view| {
                    view.flex_col()
                        .border_1()
                        .rounded(px(10.))
                        .bg(theme.surface)
                })
                .when(!grid, |view| {
                    view.items_center()
                        .min_w_0()
                        .gap(px(12.))
                        .px(px(4.))
                        .py(px(10.))
                        .border_b_1()
                })
                .child(preview)
                .child(caption);
            let open = list_action(card, theme).on_click(cx.listener(move |this, _, _, cx| {
                this.select(
                    Some(GetArtifactRequest {
                        id: id.clone(),
                        version: 0,
                    }),
                    cx,
                )
            }));
            items = items.child(
                div()
                    .relative()
                    .min_w_0()
                    .child(open)
                    .when(self.thumbnails.failed(&item.id), |view| {
                        let id = item.id.clone();
                        view.child(
                            div()
                                .absolute()
                                .top(px(8.))
                                .right(px(if grid { 8. } else { 40. }))
                                .child(
                                    icon_button(
                                        SharedString::from(format!("retry-{}", id)),
                                        "retry",
                                        tt("common.action.retry"),
                                        theme,
                                    )
                                    .on_click(cx.listener(
                                        move |this, _, _, cx| this.retry_thumbnail(&id, cx),
                                    )),
                                ),
                        )
                    })
                    .child(
                        div()
                            .absolute()
                            .right(px(8.))
                            .bottom(px(15.))
                            .child(self.actions(item, theme, cx)),
                    ),
            );
        }
        body = body.child(items);
        if !data.next_page_token.is_empty() || !self.request.page_token.is_empty() {
            let next = data.next_page_token.clone();
            body = body.child(
                row()
                    .gap(px(6.))
                    .when(!self.request.page_token.is_empty(), |view| {
                        view.child(
                            button("first", tt("common.pagination.first"), theme)
                                .on_click(cx.listener(|this, _, _, cx| this.search(cx))),
                        )
                    })
                    .when(!next.is_empty(), |view| {
                        view.child(
                            button("next", tt("common.pagination.next"), theme).on_click(
                                cx.listener(move |this, _, _, cx| {
                                    this.request.page_token.clone_from(&next);
                                    this.load(cx)
                                }),
                            ),
                        )
                    }),
            );
        }
        frame.child(body)
    }

    fn filters(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let (glyph, hint) = if self.grid {
            ("list", tt("common.view.list"))
        } else {
            ("grid", tt("common.view.grid"))
        };
        column()
            .flex_none()
            .child(
                pane::toolbar(theme)
                    .gap(px(0.))
                    .children(
                        [
                            (Filter::All, tt("common.filter.all")),
                            (Filter::Mine, tt("common.filter.owned")),
                            (Filter::Shared, tt("common.visibility.shared")),
                        ]
                        .map(|(filter, label)| {
                            pane::tab(
                                ("artifact-filter", filter as usize),
                                label,
                                self.request.filter() == filter,
                                theme,
                            )
                            .on_click(cx.listener(
                                move |this, _, _, cx| {
                                    this.request.filter = filter as i32;
                                    this.search(cx)
                                },
                            ))
                        }),
                    )
                    .child(div().flex_1())
                    .child(
                        icon_button("toggle", glyph, hint, theme).on_click(cx.listener(
                            |this, _, _, cx| {
                                this.grid = !this.grid;
                                cx.notify();
                            },
                        )),
                    )
                    .child(
                        icon_button("reload", "refresh", tt("common.action.refresh"), theme)
                            .disabled(self.catalog.loading())
                            .on_click(cx.listener(|this, _, _, cx| this.load(cx))),
                    ),
            )
            .child(
                pane::toolbar(theme)
                    .child(tt("artifacts.catalog.search"))
                    .child(div().flex_1().min_w_0().child(self.search.clone()))
                    .child(
                        icon_button("search", "search", tt("common.action.search"), theme)
                            .on_click(cx.listener(|this, _, _, cx| this.search(cx))),
                    ),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn authors_and_invalid_dates_have_no_empty_separator() {
        let mut item = Artifact {
            owner_name: "Editor".into(),
            ..Default::default()
        };
        assert_eq!(updated(&item), "Editor");
        item.owner_name.clear();
        assert_eq!(updated(&item), tt("artifacts.author.unknown"));
        item.mine = true;
        assert_eq!(updated(&item), "");
        assert_eq!(author(&item), None);
    }

    #[test]
    fn gallery_sizes_follow_container_breakpoints() {
        for (width, presets, cards) in [
            (300., 2, 1),
            (511., 2, 1),
            (512., 3, 1),
            (575., 3, 1),
            (576., 3, 2),
            (895., 3, 2),
            (896., 6, 3),
            (1024., 6, 3),
        ] {
            for (layout, expected) in [(Grid::presets(width), presets), (Grid::cards(width), cards)]
            {
                assert_eq!(layout.columns, expected);
                let cols = f32::from(layout.columns);
                assert!((layout.cell * cols + layout.gap * (cols - 1.) - width).abs() < 0.001);
            }
        }
    }
}
