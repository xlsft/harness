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

    pub(super) fn toolbar(&mut self, cx: &Context<Self>) -> gpui::Stateful<Div> {
        let theme = Theme::current();

        let order = self
            .menu
            .order(self.tabs.iter().map(|(tab, _)| tab.entity_id()));
        let active = self.tabs.get(self.selected).map(|(tab, _)| tab.entity_id());
        let scroll = self.menu.reveal(&order, active.as_ref());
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
            let tab = pane::workspace_tab(
                ("side-tab", id),
                self.menu.label(&id, title),
                self.selected == index,
                Some(harness_ui::icon("chat", 13., theme.muted).into_any_element()),
            );
            let tab = self
                .menu
                .activate(
                    tab,
                    id,
                    &order,
                    cx,
                    cx.listener(|this, id, _, cx| {
                        if let Some(index) = this.index(*id) {
                            this.select(index, cx)
                        }
                    }),
                )
                .when(chat.info.is_some(), |tab| {
                    pane::closable_tab(
                        tab,
                        self.selected == index,
                        disabled,
                        cx.listener(move |this, _, _, cx| {
                            this.command(&TabCommand::Close(vec![id]), cx);
                        }),
                    )
                });
            Some(
                self.menu
                    .menu(
                        ("side-menu", id),
                        tab,
                        id,
                        &order,
                        cx.listener(|this, command, _, cx| this.command(command, cx)),
                    )
                    .disabled(disabled),
            )
        });
        let header = pane::workspace_header(None);
        let header = if self.remote {
            header.child(div().flex_1())
        } else {
            header.child(pane::workspace_strip(
                "side-tabs",
                &scroll,
                tabs,
                tt("session.sideChat.create"),
                locked
                    || self.listing.loading()
                    || self.listing.error().is_some()
                    || self
                        .tabs
                        .get(self.selected)
                        .is_some_and(|(tab, _)| tab.read(cx).saving()),
                cx.listener(|this, _, _, cx| this.new_chat(String::new(), cx)),
            ))
        };
        self.ctx
            .workspace_header(crate::panes::Pane::SideChats, header, cx)
    }
}
