use super::*;
use gpui::Div;
use harness_ui::pane::TabCommand;

impl SideChats {
    pub(super) fn index(&self, id: EntityId) -> Option<usize> {
        self.tabs.iter().position(|(tab, _)| tab.entity_id() == id)
    }

    pub(super) fn cancel_close(&mut self) {
        self.deleting.clear();
        self.closing.clear();
        self.confirmation = None;
    }

    pub(super) fn command(&mut self, command: &TabCommand<EntityId>, cx: &mut Context<Self>) {
        if self.deleting.loading() {
            return;
        }
        match command {
            TabCommand::Pin(id, pinned) => self.menu.set_pinned(*id, *pinned),
            TabCommand::Close(ids) => {
                self.cancel_close();
                self.closing = ids
                    .iter()
                    .copied()
                    .filter(|id| {
                        self.index(*id).is_some_and(|index| {
                            let chat = self.tabs[index].0.read(cx);
                            chat.info.is_some() && !chat.saving()
                        })
                    })
                    .collect();
            }
            TabCommand::Duplicate(_) => return,
        }
        cx.notify();
    }

    pub(super) fn toolbar(&mut self, theme: Theme, cx: &Context<Self>) -> Div {
        let order = self
            .menu
            .order(self.tabs.iter().map(|(tab, _)| tab.entity_id()));
        let locked = self.deleting.loading();
        let tabs = order.iter().copied().filter_map(|id| {
            let index = self.index(id)?;
            let chat = self.tabs[index].0.read(cx);
            let title = match &chat.info {
                Some(info) => &info.title,
                None if order.len() > 1 => tt("sideChat.title"),
                None => return None,
            };
            let disabled = locked || chat.saving() || chat.info.is_none();
            let tab = pane::tab(
                ("side-tab", id),
                self.menu.label(&id, title),
                self.selected == index,
                theme,
            )
            .on_click(cx.listener(move |this, _, _, cx| {
                if let Some(index) = this.index(id) {
                    this.select(index, cx)
                }
            }))
            .when(chat.info.is_some(), |tab| {
                tab.child(
                    icon_button(
                        ("close-chat", id),
                        "close",
                        tt("session.sideChat.close"),
                        theme,
                    )
                    .size(11.)
                    .hit_size(20.)
                    .disabled(disabled)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        cx.stop_propagation();
                        this.command(&TabCommand::Close(vec![id]), cx);
                    })),
                )
            });
            Some(
                self.menu
                    .menu(
                        ("side-menu", id),
                        tab,
                        id,
                        &order,
                        theme,
                        cx.listener(|this, command, _, cx| this.command(command, cx)),
                    )
                    .disabled(disabled),
            )
        });
        pane::toolbar(theme)
            .child(harness_ui::icon("chat", 13., theme.muted))
            .child(
                row()
                    .id("side-tabs")
                    .h_full()
                    .min_w_0()
                    .flex_1()
                    .overflow_x_scroll()
                    .track_scroll(&self.scroll)
                    .children(tabs),
            )
            .child(
                icon_button("new-chat", "plus", tt("session.sideChat.create"), theme)
                    .disabled(locked || self.tabs[self.selected].0.read(cx).saving())
                    .on_click(cx.listener(|this, _, _, cx| this.new_chat(String::new(), cx))),
            )
    }
}
