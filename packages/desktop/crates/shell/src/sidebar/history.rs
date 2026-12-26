use gpui::{Context, Div, FontWeight, SharedString, Stateful, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, column, icon, icon_button, row, tooltip};
use harness_wire::harness::agent::v1::{SessionInfo, SessionStatus};

use super::{
    Location,
    groups::{Grouping, Section, checkout, groups},
    interactive, item,
    tree::{Entry, tree},
};
use crate::{Command, Shell, navigation::title};

const GROUP_LIMIT: usize = 5;
const FLAT_LIMIT: usize = 50;

impl Shell {
    pub(super) fn history(&self, theme: Theme, cx: &mut Context<Self>) -> impl IntoElement {
        let query = self
            .sidebar
            .search
            .as_ref()
            .map_or("", |(input, _)| input.read(cx).value());
        let groups = groups(&self.sessions, self.sidebar.grouping, query);
        let header = row()
            .debug_selector(|| "sidebar-recent".into())
            .flex_none()
            .h(px(20.))
            .mx(px(9.))
            .mb(px(4.))
            .gap(px(4.))
            .child(
                div()
                    .flex_1()
                    .text_size(px(12.))
                    .text_color(theme.strong)
                    .child(tt("Recent")),
            )
            .children(
                [
                    (Grouping::Directory, "folder", tt("Directory")),
                    (Grouping::Project, "box", tt("Project")),
                    (Grouping::Flat, "list", tt("None")),
                ]
                .map(|(mode, name, label)| {
                    icon_button(name, name, label, theme)
                        .hit_size(20.)
                        .size(13.)
                        .color(if self.sidebar.grouping == mode {
                            theme.strong
                        } else {
                            theme.muted
                        })
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.sidebar.grouping = mode;
                            cx.notify();
                        }))
                }),
            );
        column()
            .id("history")
            .flex_1()
            .min_h_0()
            .overflow_y_scroll()
            .px(px(5.))
            .py(px(11.))
            .gap(px(14.))
            .child(header)
            .when(groups.is_empty(), |view| {
                view.child(
                    div()
                        .px(px(9.))
                        .text_color(theme.muted)
                        .text_size(px(12.))
                        .child(if query.is_empty() {
                            tt("No sessions yet")
                        } else {
                            tt("Nothing found")
                        }),
                )
            })
            .children(
                groups
                    .into_iter()
                    .map(|(section, items)| self.section(section, &items, theme, cx)),
            )
    }

    fn section(
        &self,
        section: Section<'_>,
        items: &[&SessionInfo],
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Div {
        let key = section.key();
        let closed = self.sidebar.closed.contains(key);
        let mut group = column().flex_none().min_w_0();
        if section != Section::Flat {
            let label = section.label().to_owned();
            let id = SharedString::from(format!("section-{key}"));
            let header = row()
                .id(id.clone())
                .h(px(20.))
                .gap(px(4.))
                .min_w_0()
                .flex_1()
                .text_color(theme.muted)
                .text_size(px(12.))
                .child(icon(
                    if section == Section::Pinned {
                        "pin"
                    } else if closed {
                        "right"
                    } else {
                        "down"
                    },
                    11.,
                    theme.muted,
                ))
                .child(div().truncate().child(label))
                .tooltip(tooltip(match section {
                    Section::Folder(path) => path.to_owned(),
                    _ => section.label().to_owned(),
                }));
            let toggle = key.to_owned();
            let mut header =
                row()
                    .mx(px(9.))
                    .gap(px(4.))
                    .mb(px(4.))
                    .child(interactive(header, theme).on_click(cx.listener(
                        move |this, _, _, cx| {
                            if !this.sidebar.closed.remove(&toggle) {
                                this.sidebar.closed.insert(toggle.clone());
                            }
                            cx.notify();
                        },
                    )));
            if section != Section::Pinned {
                header = header.child(
                    icon_button(
                        (id.clone(), 0usize),
                        "more",
                        tt("This feature is not available in this build."),
                        theme,
                    )
                    .hit_size(20.)
                    .size(13.)
                    .disabled(true),
                );
                let local = items
                    .iter()
                    .find(|info| !info.remote && !info.cwd.is_empty());
                let cwd = match section {
                    Section::Chats => Some(""),
                    _ => local.map(|info| {
                        if self.sidebar.grouping == Grouping::Project {
                            checkout(info)
                        } else {
                            &info.cwd
                        }
                    }),
                };
                if let Some(cwd) = cwd {
                    let path = cwd.to_owned();
                    header = header.child(
                        icon_button((id, 1usize), "plus", tt("New session"), theme)
                            .hit_size(20.)
                            .size(13.)
                            .disabled(self.busy())
                            .on_click(cx.listener(move |this, _, window, cx| {
                                if this.new_session(window, cx) {
                                    this.choose_folder(path.clone(), cx);
                                }
                            })),
                    );
                }
            }
            group = group.child(header);
        }
        if closed {
            return group;
        }
        let limit = match section {
            Section::Pinned => items.len(),
            Section::Flat => FLAT_LIMIT,
            _ => GROUP_LIMIT,
        };
        let limit = if self.sidebar.expanded.contains(key) {
            items.len()
        } else {
            limit
        };
        let (visible, more) = tree(items, &self.sidebar.folded, limit);
        group
            .children(
                visible
                    .into_iter()
                    .map(|entry| self.session_row(entry, theme, cx)),
            )
            .when(more, |view| {
                let key = key.to_owned();
                view.child(
                    interactive(
                        item(SharedString::from(format!("more-{key}")), theme),
                        theme,
                    )
                    .text_color(theme.muted)
                    .text_size(px(11.))
                    .child(tt("Show more"))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.sidebar.expanded.insert(key.clone());
                        cx.notify();
                    })),
                )
            })
    }

    fn session_row(&self, entry: Entry<'_>, theme: Theme, cx: &mut Context<Self>) -> Stateful<Div> {
        let info = entry.info;
        if let Some(view) = self.rename_row(info, Location::Sidebar, theme, cx) {
            return view;
        }
        let id = info.id.clone();
        let selected = self.selected.as_ref() == Some(&id);
        let control = item(SharedString::from(format!("session-{id}")), theme)
            .debug_selector(|| format!("session-{id}"))
            .group("session-row")
            .relative()
            .when(selected, |v| v.bg(theme.hover).text_color(theme.strong))
            .when(entry.depth > 0, |view| {
                let inset = 26. * entry.depth.min(7) as f32;
                view.pl(px(9. + inset)).child(
                    div()
                        .absolute()
                        .left(px(inset - 14.))
                        .top_0()
                        .h(px(14.))
                        .w(px(18.))
                        .border_l_1()
                        .border_b_1()
                        .border_color(theme.line_strong),
                )
            })
            .when_some(entry.folded, |view, folded| {
                let key = id.clone();
                view.child(
                    div().ml(px(-3.)).child(
                        icon_button(
                            SharedString::from(format!("fold-{key}")),
                            if folded { "right" } else { "down" },
                            if folded {
                                tt("Show sub-sessions")
                            } else {
                                tt("Hide sub-sessions")
                            },
                            theme,
                        )
                        .size(11.)
                        .hit_size(16.)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            cx.stop_propagation();
                            if !this.sidebar.folded.remove(&key) {
                                this.sidebar.folded.insert(key.clone());
                            }
                            cx.notify();
                        })),
                    ),
                )
            })
            .child(
                div()
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .child(title(info).to_owned())
                    .when(info.unread, |v| {
                        v.font_weight(FontWeight::SEMIBOLD).text_color(theme.strong)
                    }),
            )
            .when(info.remote, |v| {
                v.child(
                    div()
                        .max_w(px(84.))
                        .truncate()
                        .text_size(px(10.5))
                        .text_color(theme.muted)
                        .child(if info.device_name.is_empty() {
                            tt("Remote").to_owned()
                        } else {
                            info.device_name.clone()
                        }),
                )
            })
            .children(mark(info, theme))
            .tooltip(tooltip(title(info).to_owned()));
        if self.busy() {
            return control;
        }
        let control = control.child(
            div()
                .absolute()
                .right(px(5.))
                .top(px(4.))
                .child(self.session_actions(info, Location::Sidebar, theme, cx)),
        );
        interactive(control, theme).on_click(cx.listener(move |this, _, _, cx| {
            if !selected || this.active.is_none() {
                this.navigate(Command::Open(id.clone()), cx);
            }
            this.show_sidebar = false;
            cx.notify();
        }))
    }
}

fn mark(info: &SessionInfo, theme: Theme) -> Option<Div> {
    let mark = row().mr(px(4.)).text_size(px(10.5)).flex_none();
    if info.unread {
        return Some(mark.size(px(6.)).rounded_full().bg(theme.accent));
    }
    Some(match info.status() {
        SessionStatus::Error => mark.text_color(theme.bad).child(tt("fail")),
        SessionStatus::Working => mark.child(icon("loading", 10., theme.accent)),
        SessionStatus::NeedsInput => mark.child(icon("loading", 10., theme.warn)),
        _ => {
            if let Some(pr) = &info.pull_request {
                mark.text_color(theme.muted)
                    .child(format!("PR {}", pr.number))
            } else {
                let stats = info.diff_stats.filter(|stats| stats.additions > 0)?;
                mark.text_color(theme.ok)
                    .child(format!("+{}", stats.additions))
            }
        }
    })
}
