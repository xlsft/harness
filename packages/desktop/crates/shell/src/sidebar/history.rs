use gpui::{AnyElement, Context, Div, FontWeight, SharedString, Stateful, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{LoaderSize, Theme, column, icon, icon_button, loading_mark, row, tooltip};
use harness_wire::harness::agent::v1::{SessionInfo, SessionStatus};

use super::{
    ContextMenu, Location,
    groups::{Grouping, Section},
    index::Row,
    interactive, item,
    order::{HistoryDrag, Kind},
    tree::Entry,
};
use crate::{Command, Shell, navigation::title};

impl Shell {
    pub(super) fn history_row(&self, entry: &Row, cx: &mut Context<Self>) -> AnyElement {
        let theme = Theme::current();
        let gap = !matches!(
            entry,
            Row::Recent | Row::More(_) | Row::Session { first: false, .. }
        );
        let cell = column()
            .px(px(5.))
            .w_full()
            .min_w_0()
            .when(gap, |cell| cell.pt(px(14.)));
        match entry {
            Row::Recent => cell.child(self.recent_header(cx)),
            Row::CreateProject => cell.child(
                interactive(item("create-project"))
                    .debug_selector(|| "create-project".into())
                    .gap(px(6.))
                    .child(icon("folder", 13., theme.muted))
                    .child(tt("issues.project.create"))
                    .on_click(cx.listener(|this, _, window, cx| {
                        this.edit_project(None, "", window, cx);
                    })),
            ),
            Row::Empty => cell.child(
                div()
                    .px(px(9.))
                    .text_color(theme.muted)
                    .text_size(px(12.))
                    .child(tt("session.history.empty")),
            ),
            Row::Heading {
                key,
                project,
                folder,
                ..
            } => {
                let section = if let Some(index) = project {
                    let Some(registration) = self
                        .sidebar
                        .projects
                        .catalog()
                        .and_then(|catalog| catalog.registration(*index))
                        .filter(|entry| entry.key == *key)
                    else {
                        return cell.into_any_element();
                    };
                    Section::Project(registration)
                } else if key == Section::Pinned.key() {
                    Section::Pinned
                } else if key == Section::Chats.key() {
                    Section::Chats
                } else {
                    Section::Folder(key)
                };
                cell.child(self.group_header(section, folder, cx))
            }
            Row::Session {
                id,
                depth,
                folded,
                family,
                ..
            } => {
                let Some(info) = self.sessions.get(id) else {
                    return cell.into_any_element();
                };
                cell.child(self.session_row(
                    Entry {
                        info,
                        depth: *depth,
                        folded: *folded,
                    },
                    family.clone(),
                    cx,
                ))
            }
            Row::More(key) => {
                let key = key.clone();
                cell.child(
                    interactive(item(SharedString::from(format!("more-{key}"))))
                        .text_color(theme.muted)
                        .text_size(px(11.))
                        .child(tt("session.history.showMore"))
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.sidebar.expanded.insert(key.clone());
                            this.sidebar.history.invalidate();
                            cx.notify();
                        })),
                )
            }
        }
        .into_any_element()
    }

    fn recent_header(&self, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();
        row()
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
                    .child(tt("session.history.grouping.recent")),
            )
            .children(
                [
                    (
                        Grouping::Directory,
                        "folder",
                        tt("session.history.grouping.directory"),
                    ),
                    (Grouping::Project, "box", tt("common.scope.project")),
                    (Grouping::Flat, "list", tt("session.history.grouping.none")),
                ]
                .map(|(mode, name, label)| {
                    icon_button(name, name, label)
                        .hit_size(20.)
                        .size(13.)
                        .color(if self.sidebar.grouping == mode {
                            theme.strong
                        } else {
                            theme.muted
                        })
                        .on_click(cx.listener(move |this, _, _, cx| {
                            this.sidebar.grouping = mode;
                            this.sidebar.history.invalidate();
                            if mode == Grouping::Project {
                                this.refresh_projects(cx);
                            }
                            cx.notify();
                        }))
                }),
            )
    }

    /// Current view choice for the device preference store.
    pub fn sidebar_grouping(&self) -> String {
        self.sidebar.grouping.name().to_owned()
    }

    /// Restore before connecting so project mode can load its catalog.
    pub fn set_sidebar_grouping(&mut self, saved: String) {
        self.sidebar.grouping = Grouping::from_name(&saved);
        self.sidebar.history.invalidate();
    }

    fn group_header(&self, section: Section<'_>, path: &str, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();
        let key = section.key();
        let closed = section != Section::Pinned && self.sidebar.closed.contains(key);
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
            .when_some(
                match section {
                    Section::Project(entry) => entry
                        .project
                        .local
                        .as_ref()
                        .map(|metadata| &metadata.ticker)
                        .filter(|ticker| !ticker.is_empty()),
                    _ => None,
                },
                |row, ticker| {
                    row.child(div().flex_none().text_size(px(10.5)).child(ticker.clone()))
                },
            )
            .tooltip(tooltip(match section {
                Section::Folder(path) => path.to_owned(),
                Section::Project(entry) => entry.primary().to_owned(),
                _ => section.label().to_owned(),
            }));
        let heading = row().mx(px(9.)).gap(px(4.)).mb(px(4.));
        if section == Section::Pinned {
            heading.child(header)
        } else {
            let toggle = key.to_owned();
            let drag = self.sidebar.group_drag(key, &self.sessions);
            let selector = format!("heading-{key}");
            let target = key.to_owned();
            heading
                .group("history-group")
                .child(
                    header
                        .tab_index(0)
                        .focus(|style| style.bg(theme.raised).text_color(theme.strong))
                        .debug_selector(move || selector.clone())
                        .hover(|style| style.text_color(theme.strong))
                        .cursor(gpui::CursorStyle::OpenHand)
                        .on_mouse_down(
                            gpui::MouseButton::Right,
                            cx.listener(move |this, _, _, cx| {
                                cx.stop_propagation();
                                if !this.busy() {
                                    this.sidebar.context_menu =
                                        Some(ContextMenu::Group(target.clone()));
                                    cx.notify();
                                }
                            }),
                        )
                        .on_drag(drag, |_, _, _, cx| cx.new(|_| gpui::Empty))
                        .on_click(cx.listener(move |this, _, _, cx| {
                            if !this.sidebar.closed.remove(&toggle) {
                                this.sidebar.closed.insert(toggle.clone());
                            }
                            this.sidebar.history.invalidate();
                            cx.notify();
                        })),
                )
                .children(self.group_actions(section, path, cx))
        }
    }

    fn session_row(
        &self,
        entry: Entry<'_>,
        family: std::rc::Rc<str>,
        cx: &mut Context<Self>,
    ) -> Stateful<Div> {
        let theme = Theme::current();

        let info = entry.info;
        let inset = 26. * entry.depth.min(7) as f32;
        if let Some(view) = self.rename_row(info, Location::Sidebar, cx) {
            return view.ml(px(2. + inset)).mr(px(2.)).h(px(28.));
        }
        let id = info.id.clone();
        let selected = self.page.is_none() && self.selected.as_ref() == Some(&id);
        let control = item(SharedString::from(format!("session-{id}")))
            .debug_selector(|| format!("session-{id}"))
            .group("session-row")
            .relative()
            .when(selected, |v| v.bg(theme.hover).text_color(theme.strong))
            .when(entry.depth > 0, |view| {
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
                    div()
                        .ml(px(-3.))
                        .on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation())
                        .child(
                            icon_button(
                                SharedString::from(format!("fold-{key}")),
                                if folded { "right" } else { "down" },
                                if folded {
                                    tt("session.history.expandChildren")
                                } else {
                                    tt("session.history.collapseChildren")
                                },
                            )
                            .size(11.)
                            .hit_size(16.)
                            .on_click(cx.listener(
                                move |this, _, _, cx| {
                                    cx.stop_propagation();
                                    if !this.sidebar.folded.remove(&key) {
                                        this.sidebar.folded.insert(key.clone());
                                    }
                                    this.sidebar.history.invalidate();
                                    cx.notify();
                                },
                            )),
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
                let name = if info.device_name.is_empty() {
                    tt("session.history.remote")
                } else {
                    &info.device_name
                };
                v.child(
                    div()
                        .id("device")
                        .flex_none()
                        .max_w(px(84.))
                        .truncate()
                        .text_size(px(10.5))
                        .text_color(theme.muted)
                        .when(info.device_online == Some(false), |view| view.opacity(0.6))
                        .when(!self.busy(), |view| {
                            view.group_hover("session-row", |style| style.opacity(0.))
                        })
                        .tooltip(tooltip(device_title(info, name)))
                        .child(name.to_owned()),
                )
            })
            .children(mark(info).map(|badge| {
                badge.when(!self.busy(), |view| {
                    view.group_hover("session-row", |style| style.opacity(0.))
                })
            }))
            .tooltip(tooltip(title(info).to_owned()));
        if self.busy() {
            return control;
        }
        let target = id.clone();
        let control = control
            .on_mouse_down(
                gpui::MouseButton::Right,
                cx.listener(move |this, _, _, cx| {
                    cx.stop_propagation();
                    this.sidebar.context_menu = Some(ContextMenu::Session(target.clone()));
                    cx.notify();
                }),
            )
            .child(
                div()
                    .absolute()
                    .right(px(9.))
                    .top(px(4.))
                    .on_mouse_down(gpui::MouseButton::Left, |_, _, cx| cx.stop_propagation())
                    .child(
                        self.session_actions(info, Location::Sidebar, cx)
                            .request_open(matches!(&self.sidebar.context_menu, Some(ContextMenu::Session(target)) if target == &id)),
                    ),
            );
        let drag = HistoryDrag {
            key: id.clone(),
            kind: Kind::Session(family),
            rows: self.sidebar.history_rows(&self.sessions),
        };
        interactive(control)
            .on_drag(drag, |_, _, _, cx| cx.new(|_| gpui::Empty))
            .on_click(
                cx.listener(move |this, event: &gpui::ClickEvent, window, cx| {
                    if event.click_count() == 2 {
                        this.rename(&id, Location::Sidebar, window, cx);
                        return;
                    }
                    if this.page.is_some() && this.selected.as_ref() == Some(&id) {
                        this.return_to_session(cx);
                    } else if !selected || this.active.is_none() {
                        this.navigate(Command::Open(id.clone()), cx);
                    }
                    this.show_sidebar = false;
                    cx.notify();
                }),
            )
    }
}

fn device_title(info: &SessionInfo, name: &str) -> String {
    match (info.remote_controllable, info.device_online) {
        (true, _) => format_tt("session.history.device.controllable", &[&name]),
        (_, Some(true)) => format_tt("session.history.device.inactive", &[&name]),
        (_, Some(false)) => format_tt("session.history.device.offline", &[&name]),
        (_, None) => format_tt("session.history.device.host", &[&name]),
    }
}

fn mark(info: &SessionInfo) -> Option<Div> {
    let theme = Theme::current();

    let mark = row().mr(px(4.)).text_size(px(10.5)).flex_none();
    if info.unread {
        return Some(mark.size(px(6.)).rounded_full().bg(theme.accent));
    }
    Some(match info.status() {
        SessionStatus::Error => mark
            .text_color(theme.bad)
            .child(tt("session.history.failureBadge")),
        SessionStatus::Working => mark.child(loading_mark("working", LoaderSize::Compact)),
        SessionStatus::NeedsInput => mark.child(
            div()
                .id("needs-input")
                .tooltip(tooltip(tt("scheduled.run.needsInput")))
                .child(icon("alert", 12., theme.warn)),
        ),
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
