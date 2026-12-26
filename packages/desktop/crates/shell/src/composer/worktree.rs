use super::Shell;
use crate::{controls::picker, resource::Resource};
use gpui::{App, Context, Div, Entity, Focusable, Window, div, prelude::*, px};
use harness_input::{Placeholder, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, button, menu_item, pane::switch, row};
use harness_wire::harness::agent::v1::{
    ListBranchesRequest, ListBranchesResponse, WorktreeOptions,
};

#[derive(Default)]
pub(super) struct Worktree {
    source: Option<Source>,
    branches: Resource<ListBranchesResponse>,
}

impl Worktree {
    pub(super) fn options(&self, supported: bool, cx: &App) -> Option<WorktreeOptions> {
        self.source
            .as_ref()
            .filter(|_| supported)
            .map(|source| source.options(cx))
    }
}

struct Source {
    base: Entity<TextInput>,
    pr: Entity<TextInput>,
    from_pr: bool,
}

impl Source {
    fn new(window: &mut Window, cx: &mut Context<Shell>) -> Self {
        let mut input =
            |label| cx.new(|cx| TextInput::single_line(Placeholder::Localized(label), window, cx));
        Self {
            base: input(|| tt("composer.worktree.base")),
            pr: input(|| tt("composer.worktree.pr")),
            from_pr: false,
        }
    }

    fn input(&self) -> &Entity<TextInput> {
        if self.from_pr { &self.pr } else { &self.base }
    }

    fn options(&self, cx: &App) -> WorktreeOptions {
        WorktreeOptions {
            from_pr: if self.from_pr {
                self.pr.read(cx).value().trim().into()
            } else {
                String::new()
            },
            base_ref: self.base.read(cx).value().trim().into(),
            ..Default::default()
        }
    }
}

impl Shell {
    pub(super) fn set_worktree(
        &mut self,
        enabled: bool,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        self.drafts.launch.worktree.source = enabled.then(|| Source::new(window, cx));
        self.load_draft_branches(cx);
        cx.notify();
    }

    pub(crate) fn draft_folder_changed(&mut self, cx: &mut Context<Self>) {
        if let Some(source) = &mut self.drafts.launch.worktree.source {
            source.from_pr = false;
            for field in [&source.pr, &source.base] {
                field.update(cx, |input, cx| {
                    input.replace(0..input.value().len(), "", cx);
                });
            }
        }
        self.load_draft_branches(cx);
    }

    fn load_draft_branches(&mut self, cx: &mut Context<Self>) {
        let service = self.service();
        let tree = &mut self.drafts.launch.worktree;
        if tree.source.is_none() || self.folder.path().is_empty() {
            tree.branches.clear();
            return;
        }
        let request = ListBranchesRequest {
            cwd: self.folder.path().into(),
        };
        // Clients without a branch listing can still start from HEAD or a manually entered ref.
        tree.branches.load(
            cx,
            |this| &mut this.drafts.launch.worktree.branches,
            async move { service.list_branches(request).await },
        );
    }

    pub(crate) fn worktree_controls(&self, theme: Theme, cx: &Context<Self>) -> Option<Div> {
        if self.selected.is_some() || !self.can_use_worktree() {
            return None;
        }
        let label = tt("composer.worktree.enable");
        let tree = self.drafts.launch.worktree.source.as_ref();
        let mut line = row()
            .gap(px(8.))
            .px(px(8.))
            .text_size(px(12.))
            .text_color(theme.muted)
            .child(
                switch("draft-worktree", label, tree.is_some(), theme)
                    .disabled(self.busy())
                    .on_click(cx.listener(|this, _, window, cx| {
                        this.set_worktree(this.drafts.launch.worktree.source.is_none(), window, cx);
                    })),
            )
            .child(label);
        if let Some(source) = tree {
            if !source.from_pr
                && let Some(list) = self.drafts.launch.worktree.branches.data()
                && !list.branches.is_empty()
            {
                let input = &source.base;
                let folder = gpui::SharedString::from(self.folder.path().to_owned());
                let items = list
                    .branches
                    .iter()
                    .map(|branch| {
                        let name = branch.name.clone();
                        let target = input.clone();
                        let folder = folder.clone();
                        menu_item(name.clone())
                            .selected(input.read(cx).value() == name)
                            .on_click(cx.listener(move |this, _, window, cx| {
                                if !this.busy()
                                    && this.selected.is_none()
                                    && this.folder.path() == folder.as_str()
                                    && this.drafts.launch.worktree.source.as_ref().is_some_and(
                                        |source| !source.from_pr && source.base == target,
                                    )
                                {
                                    target.update(cx, |input, cx| {
                                        input.set_value(name.clone(), window, cx)
                                    });
                                }
                            }))
                    })
                    .collect();
                line = line.child(picker(
                    "draft-branch",
                    &list.current,
                    tt("composer.worktree.branches"),
                    items,
                    self.busy(),
                    theme,
                ));
            }
            line = line
                .child(div().flex_1().min_w_0().child(source.input().clone()))
                .child(
                    button("draft-pr", tt("composer.worktree.fromPr"), theme)
                        .selected(source.from_pr)
                        .disabled(self.busy())
                        .on_click(cx.listener(|this, _, window, cx| {
                            if let Some(source) = &mut this.drafts.launch.worktree.source {
                                source.from_pr = !source.from_pr;
                                source.input().read(cx).focus_handle(cx).focus(window);
                                cx.notify();
                            }
                        })),
                );
        }
        Some(line)
    }
}
