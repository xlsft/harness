use super::Terminal;
use gpui::{Context, Div, Window, prelude::*};
use harness_locales::tt;
use harness_ui::{
    Theme, icon, icon_button,
    pane::{self, TabCommand},
    row,
};

impl Terminal {
    fn tab_command(
        &mut self,
        command: &TabCommand<String>,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if self.busy() {
            return;
        }
        match command {
            TabCommand::Pin(id, pinned) => {
                if self.find(id).is_some() {
                    self.menu.set_pinned(id.clone(), *pinned);
                    cx.notify();
                }
            }
            TabCommand::Duplicate(id) => {
                if let Some(tab) = self.find(id) {
                    let cwd = tab.info.cwd.clone();
                    self.focus.focus(window);
                    self.create(cwd, None, cx);
                }
            }
            TabCommand::Close(ids) if ids.len() == 1 => {
                if let Some(index) = self
                    .tabs
                    .iter()
                    .position(|tab| tab.info.terminal_id == ids[0])
                {
                    self.close(index, window, cx);
                }
            }
            TabCommand::Close(ids) => {
                // The shared menu has confirmed the batch. Preserve display order and stop on failure.
                let eligible = ids
                    .iter()
                    .filter(|id| !self.menu.pinned(id))
                    .cloned()
                    .collect::<Vec<_>>();
                self.kill_next(eligible.into_iter(), cx);
            }
        }
    }

    pub(super) fn toolbar(&mut self, theme: Theme, cx: &Context<Self>) -> Div {
        let ordered = self
            .menu
            .order(self.tabs.iter().map(|t| t.info.terminal_id.clone()));
        pane::toolbar(theme)
            .child(icon("term", 13., theme.muted))
            .child(
                row()
                    .id("terminal-tabs")
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .overflow_x_scroll()
                    .children(ordered.iter().filter_map(|id| {
                        let (index, tab) = self
                            .tabs
                            .iter()
                            .enumerate()
                            .find(|(_, tab)| tab.info.terminal_id == *id)?;
                        let title = if tab.info.title.is_empty() {
                            tab.info
                                .cwd
                                .rsplit('/')
                                .next()
                                .unwrap_or_default()
                                .to_owned()
                        } else {
                            tab.info.title.clone()
                        };
                        let trigger = pane::tab(
                            ("terminal-tab", index),
                            self.menu.label(id, &title),
                            index == self.selected,
                            theme,
                        )
                        .debug_selector(|| format!("terminal-tab-{index}"))
                        .on_click(cx.listener(move |pane, _, window, cx| {
                            pane.missing = false;
                            pane.selected = index;
                            pane.focus.focus(window);
                            cx.notify();
                        }))
                        .child(
                            icon_button(
                                ("terminal-close", index),
                                "close",
                                tt("session.terminal.closeTab"),
                                theme,
                            )
                            .disabled(self.busy())
                            .size(11.)
                            .hit_size(20.)
                            .on_click(cx.listener(
                                move |pane, _, window, cx| {
                                    cx.stop_propagation();
                                    pane.close(index, window, cx);
                                },
                            )),
                        );
                        Some(
                            self.menu
                                .menu(
                                    ("terminal-menu", index),
                                    trigger,
                                    id.clone(),
                                    &ordered,
                                    theme,
                                    cx.listener(Self::tab_command),
                                )
                                .disabled(self.busy()),
                        )
                    })),
            )
            .child(self.cursor.menu(theme, cx))
            .child(
                icon_button("terminal-new", "plus", tt("session.terminal.newTab"), theme)
                    .disabled(self.busy())
                    .on_click(cx.listener(|pane, _, window, cx| {
                        pane.focus.focus(window);
                        pane.create(String::new(), None, cx);
                    })),
            )
    }
}
