//! The compact project editor owns its draft and cancels pending work on disconnect.

use gpui::{
    AnyElement, Context, Entity, Focusable, Subscription, Task, Window, div, prelude::*, px,
};
use harness_input::{Placeholder, Submit, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, icon, icon_button, modal, pane, row, tooltip};

use super::save::Progress;
use crate::Shell;

pub(super) struct Editor {
    existing: bool,
    name: Entity<TextInput>,
    _submit: Subscription,
    folders: Vec<String>,
    progress: Progress,
    pending: Option<Task<()>>,
    error: Option<String>,
}

impl Editor {
    fn add(&mut self, path: String) {
        if self.folders.contains(&path) {
            self.error = Some(tt("issues.folder.duplicate").into());
        } else {
            self.folders.push(path);
            self.error = None;
        }
    }

    fn locked(&self) -> bool {
        self.pending.is_some()
    }
}

impl Shell {
    pub(in crate::sidebar) fn can_edit_projects(&self) -> bool {
        self.sidebar.grouping == crate::sidebar::groups::Grouping::Project
    }

    pub(in crate::sidebar) fn edit_project(
        &mut self,
        id: Option<&str>,
        seed: &str,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if !self.can_edit_projects()
            || self.sidebar.projects.binding.loading()
            || self.sidebar.projects.editor.is_some()
        {
            return;
        }
        let (initial, folders, progress) = if let Some(id) = id {
            let Some(entry) = self
                .sidebar
                .projects
                .catalog()
                .and_then(|catalog| catalog.registered().find(|entry| entry.project.id == id))
            else {
                return;
            };
            let folders = entry
                .folders
                .iter()
                .map(|link| link.folder.clone())
                .collect::<Vec<_>>();
            let name = entry
                .project
                .local
                .as_ref()
                .or(entry.project.metadata.as_ref())
                .map(|data| data.name.as_str())
                .filter(|name| !name.is_empty())
                .unwrap_or(&entry.project.id);
            (
                name.to_owned(),
                folders.clone(),
                Progress {
                    id: id.to_owned(),
                    saved: folders,
                    board_created: true,
                },
            )
        } else {
            let name = crate::sidebar::basename(seed).to_owned();
            let folders = (!seed.is_empty())
                .then(|| seed.to_owned())
                .into_iter()
                .collect();
            (name, folders, Progress::default())
        };
        self.sidebar.projects.catalog.cancel();
        let name = cx.new(|cx| {
            let mut field = TextInput::single_line(
                Placeholder::Localized(|| tt("issues.project.name")),
                window,
                cx,
            );
            field.set_value(initial, window, cx);
            field
        });
        let submit = cx.subscribe(&name, |this, _, _: &Submit, cx| this.save_project(cx));
        self.sidebar.projects.editor = Some(Editor {
            existing: id.is_some(),
            name,
            _submit: submit,
            folders,
            progress,
            pending: None,
            error: None,
        });
        cx.notify();
    }

    fn dismiss_project(&mut self, cx: &mut Context<Self>) {
        if self
            .sidebar
            .projects
            .editor
            .as_ref()
            .is_some_and(Editor::locked)
        {
            return;
        }
        self.sidebar.projects.editor = None;
        cx.notify();
    }

    fn add_project_folder(&mut self, cx: &mut Context<Self>) {
        if self
            .sidebar
            .projects
            .editor
            .as_ref()
            .is_none_or(Editor::locked)
        {
            return;
        }
        let picker = self.pick_directory(cx);
        let Some(editor) = self.sidebar.projects.editor.as_mut() else {
            return;
        };
        editor.error = None;
        editor.pending = Some(cx.spawn(async move |owner, cx| {
            let result = picker.await;
            let _ = owner.update(cx, |this, cx| {
                let Some(editor) = this.sidebar.projects.editor.as_mut() else {
                    return;
                };
                editor.pending = None;
                match result {
                    Ok(Some(path)) => editor.add(path),
                    Ok(None) => {}
                    Err(error) => editor.error = Some(error),
                }
                cx.notify();
            });
        }));
        cx.notify();
    }

    fn save_project(&mut self, cx: &mut Context<Self>) {
        let service = self.service();
        let Some(editor) = self
            .sidebar
            .projects
            .editor
            .as_mut()
            .filter(|editor| !editor.locked())
        else {
            return;
        };
        editor.error = None;
        let name = editor.name.read(cx).value().to_owned();
        let folders = editor.folders.clone();
        let mut progress = editor.progress.clone();
        editor.pending = Some(cx.spawn(async move |owner, cx| {
            let result = progress.save(service, &name, &folders).await;
            let _ = owner.update(cx, |this, cx| {
                let Some(editor) = this.sidebar.projects.editor.as_mut() else {
                    return;
                };
                match result {
                    Ok(()) => {
                        this.sidebar.projects.editor = None;
                        this.refresh_projects(cx);
                    }
                    Err(error) => {
                        editor.pending = None;
                        editor.progress = progress;
                        editor.error = Some(error);
                    }
                }
                cx.notify();
            });
        }));
        cx.notify();
    }

    pub(in crate::sidebar) fn project_dialog(
        &self,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Option<AnyElement> {
        let editor = self.sidebar.projects.editor.as_ref()?;
        let creating = !editor.existing;
        let pending = editor.locked();
        let title = super::editor_title(editor.existing);
        let mut dialog = modal("project-editor", title, theme)
            .width(480.)
            .when(!pending, |dialog| {
                dialog.on_dismiss(cx.listener(|this, _: &(), _, cx| this.dismiss_project(cx)))
            });
        let name = if editor.progress.id.is_empty() && !pending {
            dialog = dialog.initial_focus(editor.name.read(cx).focus_handle(cx));
            editor.name.clone().into_any_element()
        } else {
            div()
                .truncate()
                .child(editor.name.read(cx).value().to_owned())
                .into_any_element()
        };
        let body = column()
            .debug_selector(|| "project-dialog".into())
            .gap(px(8.))
            .child(pane::field(tt("issues.project.name"), name, theme))
            .child(pane::setting(
                tt("issues.folder.sources"),
                button("add-project-folder", tt("issues.folder.add"), theme)
                    .disabled(pending)
                    .on_click(cx.listener(|this, _, _, cx| this.add_project_folder(cx))),
                theme,
            ))
            .child(
                div()
                    .text_color(theme.muted)
                    .text_size(px(12.))
                    .child(tt("issues.folder.localHint")),
            )
            .when(editor.folders.is_empty(), |v| {
                v.child(pane::caption(tt("issues.folder.empty"), "", theme))
            })
            .children(editor.folders.iter().enumerate().map(|(index, path)| {
                row()
                    .gap(px(8.))
                    .flex_none()
                    .child(icon("folder", 14., theme.muted))
                    .child(
                        div()
                            .id(("project-folder", index))
                            .flex_1()
                            .min_w_0()
                            .truncate()
                            .child(path.clone())
                            .tooltip(tooltip(path.clone())),
                    )
                    .child(
                        icon_button(
                            ("remove-project-folder", index),
                            "x",
                            format_tt("issues.folder.remove", &[path]),
                            theme,
                        )
                        .disabled(pending)
                        .on_click(cx.listener(move |this, _, _, cx| {
                            if let Some(editor) = this.sidebar.projects.editor.as_mut()
                                && !editor.locked()
                                && index < editor.folders.len()
                            {
                                editor.folders.remove(index);
                                editor.error = None;
                                cx.notify();
                            }
                        })),
                    )
            }))
            .when_some(editor.error.clone(), |v, error| {
                v.child(pane::error(error, theme))
            });
        let footer = row()
            .gap(px(8.))
            .justify_end()
            .child(
                button("cancel-project", tt("common.action.cancel"), theme)
                    .disabled(pending)
                    .on_click(cx.listener(|this, _, _, cx| this.dismiss_project(cx))),
            )
            .child(
                div().debug_selector(|| "save-project".into()).child(
                    button(
                        "save-project",
                        if creating {
                            title
                        } else {
                            tt("common.action.save")
                        },
                        theme,
                    )
                    .primary()
                    .disabled(pending)
                    .on_click(cx.listener(|this, _, _, cx| this.save_project(cx))),
                ),
            );
        Some(dialog.child(body).footer(footer).into_any_element())
    }
}
