use super::Terminal;
use gpui::{Context, Div, Window, prelude::*};
use harness_locales::tt;
use harness_ui::{
    Theme, icon,
    pane::{self, TabCommand},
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

    pub(super) fn toolbar(&mut self, cx: &Context<Self>) -> gpui::Stateful<Div> {
        let theme = Theme::current();

        let ordered = self
            .menu
            .order(self.tabs.iter().map(|t| t.info.terminal_id.clone()));
        let selected = self
            .tabs
            .get(self.selected)
            .map(|tab| &tab.info.terminal_id);
        let scroll = self.menu.reveal(&ordered, selected);
        let tabs = ordered.iter().filter_map(|id| {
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
                    .filter(|name| !name.is_empty())
                    .unwrap_or("shell")
                    .to_owned()
            } else {
                tab.info.title.clone()
            };
            let trigger = pane::workspace_tab(
                ("terminal-tab", index),
                self.menu.label(id, &title),
                index == self.selected,
                Some(icon("term", 13., theme.muted).into_any_element()),
            )
            .when_some(tab.info.exit_code, |item, code| {
                item.child(
                    gpui::div()
                        .text_size(gpui::px(11.))
                        .text_color(if code == 0 { theme.muted } else { theme.bad })
                        .child(code.to_string()),
                )
            })
            .when(
                tab.info.running
                    && tab.info.exit_code.is_none()
                    && tab.input.is_none()
                    && !tab.failed,
                |item| {
                    item.child(
                        gpui::div()
                            .text_size(gpui::px(11.))
                            .text_color(theme.warn)
                            .id(("terminal-reconnecting", index))
                            .tooltip(harness_ui::tooltip(tt("terminal.status.reconnecting")))
                            .child("●"),
                    )
                },
            )
            .debug_selector(|| format!("terminal-tab-{index}"))
            .on_click(cx.listener(|pane, _, window, _| pane.focus.focus(window)));
            let trigger = self.menu.activate(
                trigger,
                id.clone(),
                &ordered,
                cx,
                cx.listener(|pane, id, _, cx| {
                    if let Some(index) =
                        pane.tabs.iter().position(|tab| &tab.info.terminal_id == id)
                    {
                        pane.missing = false;
                        pane.selected = index;
                        cx.notify();
                    }
                }),
            );
            let trigger = pane::closable_tab(
                trigger,
                index == self.selected,
                self.busy(),
                cx.listener(move |pane, _, window, cx| pane.close(index, window, cx)),
            );
            Some(
                self.menu
                    .menu(
                        ("terminal-menu", index),
                        trigger,
                        id.clone(),
                        &ordered,
                        cx.listener(Self::tab_command),
                    )
                    .disabled(self.busy()),
            )
        });
        let header = pane::workspace_header(Some(tt("workspace.pane.terminal")));
        let header = if self.remote.is_some() {
            header.child(gpui::div().flex_1())
        } else {
            header.child(pane::workspace_strip(
                "terminal-tabs",
                &scroll,
                tabs,
                tt("session.terminal.newTab"),
                self.busy(),
                cx.listener(|pane, _, window, cx| {
                    pane.focus.focus(window);
                    pane.create(String::new(), None, cx);
                }),
            ))
        };
        self.ctx.workspace_header(
            crate::panes::Pane::Terminal,
            header.child(self.settings(cx)),
            cx,
        )
    }
}
