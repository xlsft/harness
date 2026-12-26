//! Typed paths, recent directories and system picker all trigger a fresh scan.
use super::*;
use harness_ui::tooltip;

const RECENT_LIMIT: usize = 6;

impl Imports {
    pub(super) fn dirty(&self, cx: &App) -> bool {
        let value = self.entry.read(cx).value().trim();
        !value.is_empty() && value != self.folder
    }

    pub(super) fn manual(&mut self, cx: &mut Context<Self>) {
        let path = self.entry.read(cx).value().trim().to_owned();
        if path.is_empty() || self.run.busy() || self.picker.loading() {
            return;
        }
        self.folder = path;
        self.picker.clear();
        self.scan(cx);
    }

    fn edit_path(&mut self, path: &str, window: &mut Window, cx: &mut Context<Self>) {
        self.entry
            .update(cx, |input, cx| input.set_value(path, window, cx));
    }

    fn pick(&mut self, cx: &mut Context<Self>) {
        if self.run.busy() || self.picker.loading() {
            return;
        }
        let Ok(pick) = self
            .ctx
            .shell
            .update(cx, |shell, cx| shell.pick_directory(cx))
        else {
            return;
        };
        self.picker.load_then(
            cx,
            |this| &mut this.picker,
            pick,
            |this, cx| {
                if let Some(Some(path)) = this.picker.take() {
                    this.folder = path;
                    this.scan(cx);
                }
            },
        );
    }

    pub(super) fn folder_controls(
        &self,
        source: &agent::ImportSourceInfo,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Div {
        let mut controls = column().gap(px(6.)).child(self.entry.clone()).child(
            row()
                .gap(px(6.))
                .flex_wrap()
                .when(source.user_level, |row| {
                    row.child(
                        button("import-machine", tt("host.label.local"), theme)
                            .selected(self.folder.is_empty() && !self.dirty(cx))
                            .disabled(self.picker.loading())
                            .on_click(cx.listener(|this, _, window, cx| {
                                this.edit_path("", window, cx);
                                this.folder.clear();
                                this.picker.clear();
                                this.scan(cx);
                            })),
                    )
                })
                .child(
                    button("import-folder", tt("session.folder.browse"), theme)
                        .disabled(self.picker.loading())
                        .on_click(cx.listener(|this, _, window, cx| {
                            this.edit_path("", window, cx);
                            this.pick(cx);
                        })),
                )
                .child(
                    button("import-path", tt("settings.import.scan"), theme)
                        .disabled(
                            self.entry.read(cx).value().trim().is_empty() || self.picker.loading(),
                        )
                        .on_click(cx.listener(|this, _, _, cx| this.manual(cx))),
                ),
        );
        if self.scan.data().is_none()
            && !self.picker.loading()
            && let Some(shell) = self.ctx.shell.upgrade()
        {
            let mut recent = row().gap(px(4.)).flex_wrap();
            for (index, folder) in shell
                .read(cx)
                .folder
                .recent
                .iter()
                .take(RECENT_LIMIT)
                .enumerate()
            {
                let path = folder.path.clone();
                recent = recent.child(
                    gpui::div()
                        .id(("import-recent-path", index))
                        .tooltip(tooltip(path.clone()))
                        .child(
                            button(("import-recent", index), folder.name.clone(), theme).on_click(
                                cx.listener(move |this, _, window, cx| {
                                    this.edit_path(&path, window, cx);
                                    this.manual(cx);
                                }),
                            ),
                        ),
                );
            }
            controls = controls.child(recent);
        }
        controls
    }
}
