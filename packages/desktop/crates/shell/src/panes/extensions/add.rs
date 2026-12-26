use super::{Extensions, Listing, operation::Change};
use gpui::{AnyElement, App, Context, Div, Entity, Subscription, Window, prelude::*, px};
use harness_input::{Changed, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, icon_button, menu_item, pane, row};
use harness_wire::harness::agent::v1::{
    AddPluginMarketplaceRequest, CreateSkillRequest, InstallPluginRequest,
};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Mode {
    Skill,
    Plugin,
    Marketplace,
}

impl Mode {
    fn label(self) -> &'static str {
        match self {
            Self::Skill => tt("extensions.skills.create"),
            Self::Plugin => tt("extensions.plugins.install"),
            Self::Marketplace => tt("extensions.plugins.market"),
        }
    }
}

pub(super) struct Draft {
    mode: Mode,
    value: Entity<TextInput>,
    description: Entity<TextInput>,
    instructions: Entity<TextInput>,
    project: bool,
    _watch: [Subscription; 3],
}

fn valid_name(name: &str) -> bool {
    !name.is_empty()
        && name
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
}

impl Draft {
    fn change(&self, cwd: &str, cx: &App) -> Option<Change> {
        let input = self.value.read(cx);
        let name = input.value().trim();
        if input.composing() || name.is_empty() {
            return None;
        }
        match self.mode {
            Mode::Skill => {
                let description = self.description.read(cx);
                let body = self.instructions.read(cx);
                if !valid_name(name)
                    || description.composing()
                    || description.value().trim().is_empty()
                    || body.composing()
                    || (self.project && cwd.is_empty())
                {
                    return None;
                }
                Some(Change::Create(CreateSkillRequest {
                    name: name.into(),
                    description: description.value().trim().into(),
                    body: body.value().into(),
                    cwd: if self.project {
                        cwd.into()
                    } else {
                        String::new()
                    },
                }))
            }
            Mode::Plugin => Some(Change::InstallPlugin(InstallPluginRequest {
                spec: name.into(),
                cwd: cwd.into(),
            })),
            Mode::Marketplace => Some(Change::AddMarketplace(AddPluginMarketplaceRequest {
                source: name.into(),
            })),
        }
    }
}

impl Extensions {
    pub(super) fn editing(&self) -> bool {
        self.form.is_some() || self.draft.is_some()
    }

    pub(super) fn close_editor(&mut self, cx: &mut Context<Self>) {
        if !self.save.loading() {
            self.form = None;
            self.draft = None;
            self.save.clear();
            cx.notify();
        }
    }

    fn start_draft(&mut self, mode: Mode, window: &mut Window, cx: &mut Context<Self>) {
        if self.save.loading() || self.editing() {
            return;
        }
        self.selected = None;
        self.skill.clear();
        self.save.clear();
        let value = cx.new(|cx| TextInput::single_line("", window, cx));
        let description = cx.new(|cx| TextInput::single_line("", window, cx));
        let instructions = cx.new(|cx| TextInput::new("", window, cx));
        let watch = [&value, &description, &instructions]
            .map(|field| cx.subscribe(field, |_, _, _: &Changed, cx| cx.notify()));
        self.draft = Some(Draft {
            mode,
            value,
            description,
            instructions,
            project: false,
            _watch: watch,
        });
        cx.notify();
    }

    pub(super) fn add_action(&self, theme: Theme, cx: &Context<Self>) -> Option<AnyElement> {
        if self.editing() {
            return None;
        }
        let busy = self.save.loading();
        Some(match self.listing.data()? {
            Listing::Connectors(_) => icon_button(
                "mcp-add",
                "plus",
                tt("extensions.server.createTitle"),
                theme,
            )
            .disabled(busy)
            .on_click(cx.listener(|this, _, window, cx| this.add(window, cx)))
            .into_any_element(),
            Listing::Skills(_) => icon_button("skill-add", "plus", Mode::Skill.label(), theme)
                .disabled(busy)
                .on_click(
                    cx.listener(|this, _, window, cx| this.start_draft(Mode::Skill, window, cx)),
                )
                .into_any_element(),
            Listing::Plugins(_) => pane::select_menu("plugin-add", tt("common.action.add"), theme)
                .disabled(busy)
                .items([Mode::Plugin, Mode::Marketplace].map(|mode| {
                    menu_item(mode.label()).on_click(
                        cx.listener(move |this, _, window, cx| this.start_draft(mode, window, cx)),
                    )
                }))
                .into_any_element(),
            _ => return None,
        })
    }

    pub(super) fn draft_editor(
        &self,
        draft: &Draft,
        theme: Theme,
        cx: &Context<Self>,
    ) -> AnyElement {
        let label = if draft.mode == Mode::Skill {
            tt("common.field.name")
        } else {
            tt("extensions.plugins.source")
        };
        let busy = self.save.loading();
        let mut editor = pane::body("extension-draft", theme)
            .gap(px(8.))
            .child(pane::section(draft.mode.label(), theme))
            .child(pane::field(label, draft.value.clone(), theme));
        if draft.mode == Mode::Skill {
            editor = editor
                .child(pane::field(
                    tt("extensions.skills.description"),
                    draft.description.clone(),
                    theme,
                ))
                .child(pane::field(
                    tt("scheduled.editor.instructions"),
                    draft.instructions.clone(),
                    theme,
                ));
            if let Some(Listing::Skills(data)) = self.listing.data()
                && !self.folder.is_empty()
                && data.folder_trusted
            {
                let label = tt("common.scope.project");
                editor = editor.child(pane::setting(
                    label,
                    pane::switch("project-skill", label, draft.project, theme)
                        .disabled(busy)
                        .on_click(cx.listener(|this, _, _, cx| {
                            if let Some(draft) = &mut this.draft {
                                draft.project = !draft.project;
                                cx.notify();
                            }
                        })),
                    theme,
                ));
            }
        }
        editor
            .child(self.editor_actions(
                draft.mode.label(),
                draft.value.read(cx).value(),
                draft.change(&self.folder, cx).is_some(),
                theme,
                cx,
            ))
            .into_any_element()
    }

    pub(super) fn editor_actions(
        &self,
        submit: &'static str,
        name: &str,
        valid: bool,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let busy = self.save.loading();
        row()
            .gap(px(8.))
            .child(
                button("dismiss-extension", tt("common.action.cancel"), theme)
                    .disabled(busy)
                    .on_click(cx.listener(|this, _, _, cx| this.close_editor(cx))),
            )
            .child(
                pane::select_menu("submit-extension", submit, theme)
                    .disabled(busy || !valid)
                    .item(
                        menu_item(submit)
                            .description(format_tt("extensions.connectors.confirmUpdate", &[&name]))
                            .on_click(cx.listener(|this, _, _, cx| {
                                if let Some(draft) = &this.draft {
                                    if let Some(change) = draft.change(&this.folder, cx) {
                                        this.apply_change(change, cx);
                                    }
                                } else {
                                    this.submit_server(cx);
                                }
                            })),
                    ),
            )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn local_skill_names_cannot_escape_the_destination_folder() {
        assert!(valid_name("review_1-foo"));
        for invalid in ["", "../outside", "a/b", "a b", "a.b", "a\\b"] {
            assert!(!valid_name(invalid));
        }
    }
}
