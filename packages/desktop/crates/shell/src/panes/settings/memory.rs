//! Private project notes. The server returns the whole project after each edit.
use super::{PaneContext, Resource};
use gpui::{App, Context, Entity, Focusable, Subscription, Window, div, prelude::*, px};
use harness_input::{Changed, Confirmation, Placeholder, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, button, column, list_action, menu_item, pane, row};
use harness_wire::harness::agent::v1::{
    AutoMemoryFile, AutoMemoryProject, DeleteAutoMemoryFileRequest, ListAutoMemoryRequest,
    SaveAutoMemoryFileRequest,
};

const TEMPLATE: &str = "---\nname: \ndescription: \ntype: project\n---\n\n";

pub(super) struct Notes {
    ctx: PaneContext,
    list: Resource<Vec<AutoMemoryProject>>,
    projects: Vec<AutoMemoryProject>,
    selected: usize,
    editor: Option<Editor>,
    write: Resource<AutoMemoryProject>,
}

struct Editor {
    existing: Option<String>,
    name: Entity<TextInput>,
    content: Entity<TextInput>,
    confirmation: Option<Confirmation>,
    _changed: [Subscription; 2],
}

fn existing_file<'a>(name: &str, project: &'a AutoMemoryProject) -> Option<&'a AutoMemoryFile> {
    let name = name.trim();
    let base = name.strip_suffix(".md").unwrap_or(name);
    project
        .files
        .iter()
        .find(|file| file.name.strip_suffix(".md") == Some(base))
}

fn select_current(projects: &[AutoMemoryProject]) -> usize {
    projects
        .iter()
        .position(|project| project.current)
        .unwrap_or_default()
}

impl Editor {
    fn new(file: Option<&AutoMemoryFile>, window: &mut Window, cx: &mut Context<Notes>) -> Self {
        let name = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("settings.memory.nameHint")),
                window,
                cx,
            )
        });
        let content = cx.new(|cx| {
            let mut input = TextInput::new("", window, cx);
            input.set_value(
                file.map_or(TEMPLATE, |file| file.content.as_str()),
                window,
                cx,
            );
            input
        });
        let focus = if file.is_some() { &content } else { &name };
        window.focus(&focus.read(cx).focus_handle(cx));
        Self {
            existing: file.map(|file| file.name.clone()),
            _changed: [&name, &content]
                .map(|input| cx.subscribe(input, |_, _, _: &Changed, cx| cx.notify())),
            name,
            content,
            confirmation: None,
        }
    }

    fn name<'a>(&'a self, cx: &'a App) -> &'a str {
        self.existing
            .as_deref()
            .unwrap_or_else(|| self.name.read(cx).value().trim())
    }

    fn valid(&self, project: &AutoMemoryProject, cx: &App) -> bool {
        !self.content.read(cx).composing()
            && !self.name.read(cx).composing()
            && !self.name(cx).is_empty()
            && (self.existing.is_some() || existing_file(self.name(cx), project).is_none())
    }

    fn view(
        &self,
        project: &AutoMemoryProject,
        pending: bool,
        theme: Theme,
        cx: &mut Context<Notes>,
    ) -> gpui::Div {
        let mut body = column().gap(px(8.)).flex_none();
        if let Some(name) = &self.existing {
            body = body.child(name.clone());
        } else {
            body = body
                .child(pane::field(
                    tt("settings.memory.name"),
                    self.name.clone(),
                    theme,
                ))
                .when(existing_file(self.name(cx), project).is_some(), |body| {
                    body.child(pane::error(tt("settings.memory.duplicate"), theme))
                });
        }
        body = body.child(pane::field(
            tt("settings.memory.note"),
            self.content.clone(),
            theme,
        ));
        let mut actions = row().flex_wrap().gap(px(6.));
        if let Some(confirm) = &self.confirmation {
            body = body.child(confirm.field(theme));
        } else {
            actions = actions.child(
                button("save-note", tt("common.action.save"), theme)
                    .primary()
                    .disabled(pending || !self.valid(project, cx))
                    .on_click(cx.listener(|this, _, _, cx| this.submit(cx))),
            );
        }
        actions = actions.child(
            button("cancel-note", tt("common.action.cancel"), theme)
                .disabled(pending)
                .on_click(cx.listener(|this, _, _, cx| {
                    if let Some(editor) = &mut this.editor
                        && editor.confirmation.is_some()
                    {
                        editor.confirmation = None;
                    } else {
                        this.editor = None;
                    }
                    this.write.clear();
                    cx.notify();
                })),
        );
        if let Some(name) = self.existing.clone() {
            actions = actions.child(
                button("delete-note", tt("common.action.delete"), theme)
                    .color(theme.bad)
                    .disabled(
                        pending
                            || self
                                .confirmation
                                .as_ref()
                                .is_some_and(|confirm| !confirm.valid(cx)),
                    )
                    .on_click(cx.listener(move |this, _, window, cx| {
                        if let Some(editor) = &mut this.editor
                            && editor.confirmation.is_none()
                        {
                            editor.confirmation = Some(Confirmation::new(name.clone(), window, cx));
                            cx.notify();
                        } else {
                            this.submit(cx);
                        }
                    })),
            );
        }
        body.child(actions)
    }
}

impl Notes {
    pub(super) fn new(ctx: PaneContext, cx: &mut Context<Self>) -> Self {
        let mut notes = Self {
            ctx,
            list: Resource::default(),
            projects: Vec::new(),
            selected: 0,
            editor: None,
            write: Resource::default(),
        };
        notes.load(cx);
        notes
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        let folder = self.ctx.project_folder();
        self.list.load_then(
            cx,
            |this| &mut this.list,
            async move {
                Ok(service
                    .list_auto_memory(ListAutoMemoryRequest { folder })
                    .await?
                    .projects)
            },
            |this, _| {
                this.projects = this.list.take().unwrap_or_default();
                this.selected = select_current(&this.projects);
            },
        );
    }

    fn submit(&mut self, cx: &mut Context<Self>) {
        let (Some(project), Some(editor)) =
            (self.projects.get(self.selected), self.editor.as_ref())
        else {
            return;
        };
        if self.write.loading() {
            return;
        }
        let delete = editor.confirmation.is_some();
        if let Some(confirm) = &editor.confirmation {
            if !confirm.valid(cx) || editor.existing.as_deref() != Some(confirm.target()) {
                return;
            }
        } else if !editor.valid(project, cx) {
            return;
        }
        let project_key = project.project_key.clone();
        let name = editor.name(cx).to_owned();
        let content = editor.content.read(cx).value().to_owned();
        let service = self.ctx.service.clone();
        let request = SaveAutoMemoryFileRequest {
            project_key: project_key.clone(),
            name: name.clone(),
            content: content.clone(),
        };
        self.write.load_then(
            cx,
            |this| &mut this.write,
            async move {
                let updated = if delete {
                    service
                        .delete_auto_memory_file(DeleteAutoMemoryFileRequest {
                            project_key: request.project_key,
                            name: request.name,
                        })
                        .await?
                        .project
                } else {
                    service.save_auto_memory_file(request).await?.project
                };
                updated
                    .filter(|p| p.project_key == project_key)
                    .ok_or_else(|| tt("settings.memory.failed").to_owned())
            },
            move |this, cx| {
                let Some(mut updated) = this.write.take() else {
                    return;
                };
                let project = &mut this.projects[this.selected];
                updated.current = project.current;
                *project = updated;
                if let Some(editor) = &mut this.editor
                    && editor.name(cx) == name
                {
                    if delete || editor.content.read(cx).value() == content {
                        this.editor = None;
                    } else {
                        // A new note is now an existing file, even when its draft changed in flight.
                        editor.existing =
                            existing_file(&name, project).map(|file| file.name.clone());
                    }
                }
            },
        );
    }
}

impl Render for Notes {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::from_appearance(window.appearance());
        if let Some(error) = self.list.error() {
            return pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load(cx)),
            );
        }
        if self.list.loading() {
            return pane::loading(theme);
        }
        let mut body = column().gap(px(8.)).flex_none().min_w_0();
        let Some(project) = self.projects.get(self.selected) else {
            return body.child(tt("settings.memory.empty"));
        };
        let pending = self.write.loading();
        let choices = self.projects.iter().enumerate().map(|(index, item)| {
            menu_item(item.project_key.clone())
                .selected(index == self.selected)
                .on_click(cx.listener(move |this, _, _, cx| {
                    if !this.write.loading() && this.selected != index {
                        this.selected = index;
                        this.editor = None;
                        this.write.clear();
                        cx.notify();
                    }
                }))
        });
        body = body.child(pane::setting(
            tt("common.scope.project"),
            row()
                .gap(px(6.))
                .flex_wrap()
                .min_w_0()
                .child(
                    pane::select_menu("project-notes", project.project_key.clone(), theme)
                        .disabled(pending)
                        .items(choices),
                )
                .child(
                    button("new-note", tt("settings.memory.new"), theme)
                        .disabled(pending)
                        .on_click(cx.listener(|this, _, window, cx| {
                            this.write.clear();
                            this.editor = Some(Editor::new(None, window, cx));
                            cx.notify();
                        })),
                ),
            theme,
        ));
        if project.files.is_empty() {
            body = body.child(
                div()
                    .text_color(theme.muted)
                    .child(tt("settings.memory.emptyProject")),
            );
        }
        for (index, file) in project.files.iter().enumerate() {
            body = body.child(
                list_action(pane::item(("note", index), theme), theme)
                    .child(pane::caption(
                        file.name.clone(),
                        file.description.clone(),
                        theme,
                    ))
                    .on_click(cx.listener(move |this, _, window, cx| {
                        if !this.write.loading() {
                            this.write.clear();
                            this.editor = Some(Editor::new(
                                this.projects[this.selected].files.get(index),
                                window,
                                cx,
                            ));
                            cx.notify();
                        }
                    })),
            );
        }
        body.when_some(self.write.error(), |body, error| {
            body.child(pane::error(error.to_owned(), theme))
        })
        .when_some(self.editor.as_ref(), |body, editor| {
            body.child(editor.view(project, pending, theme, cx))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn project_selection_prefers_current_folder_and_falls_back_to_first() {
        let mut projects = vec![AutoMemoryProject::default(); 2];
        assert_eq!(select_current(&projects), 0);
        projects[1].current = true;
        assert_eq!(select_current(&projects), 1);
    }

    #[test]
    fn new_notes_cannot_overwrite_an_existing_file_by_omitting_the_suffix() {
        let project = AutoMemoryProject {
            files: vec![AutoMemoryFile {
                name: "build.md".into(),
                ..Default::default()
            }],
            ..Default::default()
        };
        assert!(existing_file(" build ", &project).is_some());
        assert!(existing_file("build.md", &project).is_some());
        assert!(existing_file("rebuild", &project).is_none());
    }
}
