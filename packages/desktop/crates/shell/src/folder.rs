mod remote;

use std::{path::Path, rc::Rc};

use gpui::{App, Context, Div, KeyDownEvent, PathPromptOptions, div, prelude::*, px, relative};
use harness_locales::tt;
use harness_ui::{RowFocus, Theme, column, folder_action, icon, icon_button, row, tooltip};
use harness_wire::harness::agent::v1::RecentFolder;

use super::{Screen, Shell};

const SESSION_RECENT_FOLDERS: usize = 3;

pub(super) enum Picker {
    Card,
    Compact,
}

/// The new-session draft owns its folder until the user submits it.
#[derive(Default)]
pub(super) struct Folder {
    pub(super) recent: Vec<RecentFolder>,
    path: String,
    picker: Option<Rc<()>>,
    browser: Option<remote::Browser>,
}

impl Folder {
    pub(super) fn path(&self) -> &str {
        &self.path
    }

    pub(super) fn label(&self) -> &str {
        if self.path.is_empty() {
            return tt("workspace.folder.none");
        }
        Path::new(&self.path)
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or(&self.path)
    }

    pub(super) fn picking(&self) -> bool {
        self.picker.is_some()
    }

    pub(super) fn cancel(&mut self) {
        self.picker = None;
        self.browser = None;
    }

    pub(super) fn reset(&mut self) {
        self.cancel();
        self.path.clear();
    }

    pub(super) fn set(&mut self, path: String) {
        self.cancel();
        self.path = path;
    }

    fn begin(&mut self) -> Option<Rc<()>> {
        if self.picking() {
            return None;
        }
        let picker = Rc::new(());
        self.picker = Some(picker.clone());
        Some(picker)
    }

    // A native dialog can finish after navigation, even after another picker has opened.
    fn finish(&mut self, picker: &Rc<()>) -> bool {
        self.picker
            .take_if(|current| Rc::ptr_eq(current, picker))
            .is_some()
    }
}

pub(super) fn pick_directory(
    cx: &mut App,
) -> impl Future<Output = Result<Option<String>, String>> + use<> {
    let paths = cx.prompt_for_paths(PathPromptOptions {
        files: false,
        directories: true,
        multiple: false,
        prompt: Some(tt("session.folder.pickerTitle").into()),
    });
    async move {
        match paths.await {
            Ok(Ok(None)) => Ok(None),
            Ok(Ok(Some(paths))) => paths
                .first()
                .filter(|path| path.is_absolute())
                .and_then(|path| path.to_str())
                .map(|path| Some(path.to_owned()))
                .ok_or_else(|| tt("session.folder.invalidPath").to_owned()),
            _ => Err(tt("session.folder.pickerError").to_owned()),
        }
    }
}

fn next_folder(key: &str, current: usize, count: usize) -> Option<usize> {
    match key {
        "home" => Some(0),
        "end" => Some(count - 1),
        "up" | "left" => Some((current + count - 1) % count),
        "down" | "right" => Some((current + 1) % count),
        _ => None,
    }
}

impl Shell {
    fn editing_folder(&self) -> bool {
        matches!(self.screen, Screen::Sessions) && self.selected.is_none() && !self.busy()
    }

    fn can_pick_folder(&self) -> bool {
        self.editing_folder() && !self.folder.picking()
    }

    pub(super) fn choose_folder(&mut self, path: String, cx: &mut Context<Self>) {
        if !self.editing_folder() {
            return;
        }
        let changed = self.folder.path() != path;
        self.folder.set(path);
        if changed {
            self.draft_folder_changed(cx);
        }
        self.refresh_slash(cx);
        if !self.linked_draft
            && matches!(self.pending_link, Some(harness_links::DeepLink::New { .. }))
        {
            self.pending_link = None;
        }
        self.error = None;
        cx.notify();
    }

    pub(super) fn select_folder(&mut self, cx: &mut Context<Self>) {
        if !self.editing_folder() {
            return;
        }
        self.with_directory(cx, |this, path, cx| this.choose_folder(path, cx));
    }

    /// Deliver a directory only while this selection and connection are current.
    pub(super) fn with_directory(
        &mut self,
        cx: &mut Context<Self>,
        accept: impl FnOnce(&mut Self, String, &mut Context<Self>) + 'static,
    ) {
        let Some(picker) = self.folder.begin() else {
            return;
        };
        let paths = self.pick_directory(cx);
        cx.notify();
        cx.spawn(async move |view, cx| {
            let result = paths.await;
            let _ = view.update(cx, |this, cx| {
                if !this.folder.finish(&picker) {
                    return;
                }
                cx.notify();
                if this.busy() || !matches!(this.screen, Screen::Sessions) {
                    return;
                }
                match result {
                    Ok(None) => {}
                    Ok(Some(path)) => accept(this, path, cx),
                    Err(error) => this.error = Some(error),
                }
            });
        })
        .detach();
    }

    pub(super) fn folder_options(&self, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let disabled = !self.can_pick_folder();
        let current = self.folder.path();
        let mut choices = vec![(
            "",
            tt("workspace.folder.none"),
            tt("session.folder.chatBadge"),
        )];
        choices.extend(
            self.folder
                .recent
                .iter()
                .filter(|folder| folder.exists && !folder.path.is_empty())
                .take(SESSION_RECENT_FOLDERS)
                .map(|folder| {
                    (
                        folder.path.as_str(),
                        folder.name.as_str(),
                        folder.git_branch.as_str(),
                    )
                }),
        );
        if !choices.iter().any(|(path, _, _)| *path == current) {
            choices.push((current, self.folder.label(), ""));
        }
        let paths: Vec<_> = choices
            .iter()
            .map(|(path, _, _)| path.to_string())
            .collect();
        let options = column()
            .id("start-folders")
            .when(!disabled, |view| {
                view.tab_index(0)
                    .focus(|style| style.text_color(theme.accent))
                    .on_key_down(cx.listener(move |this, event: &KeyDownEvent, _, cx| {
                        if event.keystroke.modifiers.modified() {
                            return;
                        }
                        let Some(index) = paths.iter().position(|path| path == this.folder.path())
                        else {
                            return;
                        };
                        if let Some(next) = next_folder(&event.keystroke.key, index, paths.len()) {
                            this.choose_folder(paths[next].clone(), cx);
                            cx.stop_propagation();
                        }
                    }))
            })
            .children(
                choices
                    .into_iter()
                    .enumerate()
                    .map(|(index, (path, name, branch))| {
                        let selected = current == path;
                        let glyph = if path.is_empty() { "chat" } else { "folder" };
                        let path = path.to_owned();
                        row()
                            .id(("start-folder", index))
                            .tooltip(tooltip(if path.is_empty() {
                                tt("session.folder.privateHint").to_owned()
                            } else {
                                path.clone()
                            }))
                            .h(px(30.))
                            .gap(px(10.))
                            .px(px(10.))
                            .border_l_2()
                            .border_color(gpui::transparent_black())
                            .when(selected, |view| {
                                view.bg(theme.raised)
                                    .border_color(theme.accent)
                                    .text_color(theme.strong)
                            })
                            .when(!disabled, |view| {
                                folder_action(view, RowFocus::Group).on_click(cx.listener(
                                    move |this, _, _, cx| this.choose_folder(path.clone(), cx),
                                ))
                            })
                            .child(icon(glyph, 14., theme.muted))
                            .child(div().min_w_0().flex_1().truncate().child(name.to_owned()))
                            .when(!branch.is_empty(), |view| {
                                view.child(
                                    div()
                                        .id(("start-branch", index))
                                        .tooltip(tooltip(branch.to_owned()))
                                        .max_w(relative(0.5))
                                        .truncate()
                                        .text_size(px(11.))
                                        .text_color(theme.muted)
                                        .child(branch.to_owned()),
                                )
                            })
                    }),
            );
        column()
            .debug_selector(|| "start-card".into())
            .rounded(px(10.))
            .overflow_hidden()
            .bg(theme.surface)
            .border_1()
            .border_color(theme.line_strong)
            .text_color(if disabled { theme.disabled } else { theme.text })
            .text_size(px(12.5))
            .child(options)
            .child(self.folder_picker(Picker::Card, cx))
    }

    pub(super) fn folder_picker(
        &self,
        variant: Picker,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        let theme = Theme::current();

        let enabled = self.can_pick_folder();
        let empty = self.folder.path().is_empty();
        let (id, glyph, label) = match variant {
            Picker::Card => ("start-picker", "plus", tt("session.folder.browse")),
            Picker::Compact => (
                "composer-folder",
                if empty { "chat" } else { "folder" },
                self.folder.label(),
            ),
        };
        let hint = if !enabled {
            tt("common.status.busyRetry")
        } else if matches!(variant, Picker::Compact) && !empty {
            self.folder.path()
        } else {
            tt("session.folder.pickerTitle")
        };
        let button = row()
            .id(id)
            .debug_selector(move || id.into())
            .tooltip(tooltip(hint.to_owned()))
            .min_w_0()
            .when(enabled, |view| {
                folder_action(view, RowFocus::Item)
                    .on_click(cx.listener(|this, _, _, cx| this.select_folder(cx)))
            })
            .child(harness_ui::status_icon(
                "folder-state",
                if self.folder.picking() {
                    "loading"
                } else {
                    glyph
                },
                14.,
                theme.muted,
            ))
            .child(div().truncate().child(label.to_owned()));
        match variant {
            Picker::Card => button
                .h(px(34.))
                .gap(px(10.))
                .px(px(14.))
                .into_any_element(),
            Picker::Compact => row()
                .min_w_0()
                .gap(px(10.))
                .child(button.h(px(24.)).gap(px(5.)).px_1().rounded(px(5.)))
                .when(!empty, |view| {
                    view.child(
                        icon_button("clear-folder", "close", tt("workspace.folder.none"))
                            .size(12.)
                            .hit_size(24.)
                            .disabled(!enabled)
                            .on_click(
                                cx.listener(|this, _, _, cx| this.choose_folder(String::new(), cx)),
                            ),
                    )
                })
                .into_any_element(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_late_picker_cannot_override_a_link_or_complete_a_new_picker() {
        let mut folder = Folder::default();
        let old = folder.begin().unwrap();
        assert!(folder.begin().is_none());
        folder.set("/repos/linked project".into());
        assert!(!folder.finish(&old));
        assert_eq!(folder.label(), "linked project");
        let next = folder.begin().unwrap();
        assert!(!folder.finish(&old));
        assert!(folder.picking());
        assert!(folder.finish(&next));
        assert_eq!(folder.path(), "/repos/linked project");
    }

    #[test]
    fn a_session_change_discards_the_picker_and_draft_folder() {
        let mut folder = Folder::default();
        folder.set("/".into());
        assert_eq!(folder.label(), "/");
        let pending = folder.begin().unwrap();
        folder.reset();
        assert!(!folder.finish(&pending));
        assert!(!folder.picking());
        assert_eq!(folder.path(), "");
        assert_eq!(folder.label(), tt("workspace.folder.none"));
    }
    #[test]
    fn keyboard_wraps_and_skips_the_native_picker() {
        assert_eq!(next_folder("left", 0, 4), Some(3));
        assert_eq!(next_folder("down", 3, 4), Some(0));
        assert_eq!(next_folder("up", 0, 1), Some(0));
        assert_eq!(next_folder("tab", 0, 4), None);
    }
}
