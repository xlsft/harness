use gpui::{
    ClipboardItem, Context, Div, Entity, Focusable, SharedString, Stateful, Subscription, Window,
    div, prelude::*, px,
};
use harness_input::{Placeholder, Submit, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{
    Menu, MenuAnchor, MenuItem, Theme, icon, icon_button, menu, menu_item, row, tooltip,
};
use harness_wire::harness::agent::v1::{DeleteSessionRequest, SessionInfo, UpdateSessionRequest};

use crate::{Command, Shell};

#[derive(Clone, Copy, PartialEq, Eq)]
pub(crate) enum Location {
    Sidebar,
    Header,
}

pub(super) struct Rename {
    location: Location,
    id: String,
    field: Entity<TextInput>,
    _submit: Subscription,
}

pub(super) fn pin_action(pinned: bool) -> MenuItem {
    menu_item(if pinned {
        tt("session.history.unpin")
    } else {
        tt("session.history.pin")
    })
    .icon("pin")
}

pub(super) fn folder_actions(menu: Menu, path: &str, local: bool) -> Menu {
    if !std::path::Path::new(path).is_absolute() {
        return menu;
    }
    let menu = if local {
        let folder = std::path::PathBuf::from(path);
        menu.item(
            menu_item(tt("common.action.revealInFinder"))
                .icon("folder")
                .on_click(move |_, _, cx| cx.reveal_path(&folder)),
        )
    } else {
        menu
    };
    let text = path.to_owned();
    menu.item(
        menu_item(tt("common.action.copyPath"))
            .icon("copy")
            .on_click(move |_, _, cx| {
                cx.write_to_clipboard(ClipboardItem::new_string(text.clone()))
            }),
    )
}

impl Shell {
    pub(crate) fn session_actions(
        &self,
        info: &SessionInfo,
        location: Location,
        cx: &mut Context<Self>,
    ) -> Menu {
        let theme = Theme::current();

        let trigger = row()
            .id("trigger")
            .justify_center()
            .rounded(px(5.))
            .hover(|style| style.bg(theme.raised));
        let (trigger, anchor) = match location {
            Location::Sidebar => (
                trigger
                    .debug_selector(|| format!("session-actions-{}", info.id))
                    .size(px(20.))
                    .opacity(0.)
                    .group_hover("session-row", |style| style.opacity(1.))
                    .bg(theme.hover)
                    .tooltip(tooltip(tt("session.history.actions")))
                    .child(icon("more", 14., theme.strong)),
                MenuAnchor::TopRight,
            ),
            Location::Header => (
                self.title_button(crate::navigation::title(info)),
                MenuAnchor::BottomLeft,
            ),
        };
        let id = SharedString::from(info.id.clone());
        let read = id.clone();
        let unread = info.unread;
        let pin = id.clone();
        let rename = id.clone();
        let pinned = info.pinned;
        let menu_id = id.clone();
        let affected = self
            .sidebar
            .archive_preview
            .as_ref()
            .filter(|(target, _)| target == &info.id)
            .map_or(0, |(_, count)| *count);
        let actions = menu(SharedString::from(format!("actions-{id}")), trigger)
            .anchor(anchor)
            .on_open(cx.listener(move |this, _, _, cx| {
                this.sidebar.context_menu = None;
                let count = this.sessions.archive_descendants(&menu_id).len();
                this.sidebar.archive_preview = Some((menu_id.to_string(), count));
                cx.notify();
            }))
            .disabled(self.busy() || info.archived)
            .width(if location == Location::Header {
                288.
            } else {
                320.
            });
        let actions = if location == Location::Sidebar
            && !info.remote
            && !info.no_folder
            && info.parent_session_id.is_empty()
            && std::path::Path::new(&info.cwd).is_absolute()
        {
            folder_actions(actions, &info.cwd, self.active_host.is_none()).separator()
        } else {
            actions
        };
        let actions = actions
            .item(
                pin_action(pinned)
                    .debug_id("session-pin")
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.pin_session(&pin, !pinned, cx);
                    })),
            )
            .item(
                menu_item(if unread {
                    tt("inbox.action.markRead")
                } else {
                    tt("inbox.action.markUnread")
                })
                .debug_id("session-toggle-unread")
                .icon("dot")
                .on_click(cx.listener(move |this, _, _, cx| {
                    this.update_session(
                        UpdateSessionRequest {
                            session_id: read.to_string(),
                            unread: Some(!unread),
                            ..Default::default()
                        },
                        cx,
                    );
                })),
            )
            .item(
                menu_item(tt("common.action.rename"))
                    .debug_id("session-rename-action")
                    .icon("edit")
                    .on_click(cx.listener(move |this, _, window, cx| {
                        this.rename(&rename, location, window, cx)
                    })),
            );
        let actions = self.fork_action(actions, info, cx);
        let actions = if info.parent_session_id.is_empty() {
            actions
        } else {
            let child = id.clone();
            actions.separator().item(
                menu_item(tt("session.history.detach"))
                    .icon("arrow-up-right")
                    .debug_id("session-detach")
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.update_session(
                            UpdateSessionRequest {
                                session_id: child.to_string(),
                                detach_from_parent: Some(true),
                                ..Default::default()
                            },
                            cx,
                        );
                    })),
            )
        };
        let actions = self.export_actions(actions, &id, cx);
        let actions = if location == Location::Header {
            self.title_actions(actions, info, cx)
        } else {
            actions
        };
        let delete = id.clone();
        actions
            .separator()
            .item(
                menu_item(tt("session.history.archive"))
                    .debug_id("session-archive")
                    .icon("archive")
                    .description(if affected == 0 {
                        tt("session.history.archiveWarning").to_owned()
                    } else {
                        format_tt("session.history.archiveDescendants", &[&affected])
                    })
                    .confirm(tt("session.history.archiveConfirm"))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.archive_session(&id, cx);
                    })),
            )
            .item(
                menu_item(tt("common.action.delete"))
                    .debug_id("session-delete")
                    .icon("trash")
                    .danger()
                    .description(tt("session.history.deleteWarning"))
                    .confirm(tt("session.history.deleteConfirm"))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if this
                            .sessions
                            .get(&delete)
                            .is_some_and(|info| !info.archived)
                        {
                            this.resolve(
                                Command::DeleteSession(DeleteSessionRequest {
                                    session_id: delete.to_string(),
                                }),
                                cx,
                            );
                        }
                    })),
            )
    }

    fn pin_session(&mut self, id: &str, pinned: bool, cx: &mut Context<Self>) {
        self.update_session(
            UpdateSessionRequest {
                session_id: id.to_owned(),
                pinned: Some(pinned),
                ..Default::default()
            },
            cx,
        );
    }

    fn archive_session(&mut self, id: &str, cx: &mut Context<Self>) {
        self.update_session(
            UpdateSessionRequest {
                session_id: id.to_owned(),
                archived: Some(true),
                pinned: Some(false),
                ..Default::default()
            },
            cx,
        );
    }

    pub(super) fn rename(
        &mut self,
        id: &str,
        location: Location,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some(info) = self.sessions.get(id) else {
            return;
        };
        let field = cx.new(|cx| {
            let mut field = TextInput::single_line(
                Placeholder::Localized(|| tt("session.history.title")),
                window,
                cx,
            );
            field.set_value(info.title.clone(), window, cx);
            field
        });
        field.read(cx).focus_handle(cx).focus(window);
        let submit = cx.subscribe(&field, |this, _, _: &Submit, cx| this.save_title(cx));
        self.sidebar.rename = Some(Rename {
            location,
            id: id.to_owned(),
            field,
            _submit: submit,
        });
        cx.notify();
    }

    fn save_title(&mut self, cx: &mut Context<Self>) {
        let Some(Rename { id, field, .. }) = &self.sidebar.rename else {
            return;
        };
        let value = field.read(cx).value().trim();
        if value.is_empty() || self.busy() {
            return;
        }
        if self
            .sessions
            .get(id)
            .is_some_and(|info| info.title == value)
        {
            self.sidebar.rename = None;
            cx.notify();
            return;
        }
        self.update_session(
            UpdateSessionRequest {
                session_id: id.clone(),
                title: Some(value.to_owned()),
                ..Default::default()
            },
            cx,
        );
        if self.resolving {
            self.sidebar.rename = None;
        }
    }

    fn update_session(&mut self, request: UpdateSessionRequest, cx: &mut Context<Self>) {
        if self.busy()
            || self
                .sessions
                .get(&request.session_id)
                .is_none_or(|info| info.archived)
        {
            return;
        }
        self.resolve(Command::UpdateSession(request), cx);
    }

    pub(crate) fn rename_row(
        &self,
        info: &SessionInfo,
        location: Location,
        cx: &mut Context<Self>,
    ) -> Option<Stateful<Div>> {
        let Rename {
            id,
            field,
            location: current,
            ..
        } = self.sidebar.rename.as_ref()?;
        if *id != info.id || location != *current {
            return None;
        }
        let cancel = icon_button("dismiss", "x", tt("common.action.cancel"))
            .hit_size(22.)
            .size(13.)
            .on_click(cx.listener(|this, _, _, cx| {
                this.sidebar.rename = None;
                cx.notify();
            }));
        Some(
            row()
                .id("rename")
                .h(px(32.))
                .gap(px(3.))
                .px(px(5.))
                .child(
                    div()
                        .debug_selector(|| "session-rename".into())
                        .flex_1()
                        .min_w_0()
                        .child(field.clone()),
                )
                .child(
                    icon_button("save", "check", tt("common.action.save"))
                        .hit_size(22.)
                        .size(13.)
                        .disabled(self.busy())
                        .on_click(cx.listener(|this, _, _, cx| this.save_title(cx))),
                )
                .child(cancel),
        )
    }
}
