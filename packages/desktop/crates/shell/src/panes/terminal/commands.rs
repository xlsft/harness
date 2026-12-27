use super::{Tab, Terminal};
use gpui::{ClipboardItem, Context, Div, Window, div, prelude::*};
use harness_locales::tt;
use harness_ui::{Menu, MenuItem, menu, menu_item};

impl Terminal {
    fn clear_command(cx: &Context<Self>) -> MenuItem {
        menu_item(tt("terminal.action.clear"))
            .debug_id("terminal-clear")
            .on_click(cx.listener(|pane, _, window, cx| {
                if let Some(tab) = pane.tabs.get_mut(pane.selected) {
                    tab.clear_selection();
                    tab.parser.screen_mut().clear_scrollback();
                    tab.parser.process(b"\x1b[2J\x1b[H");
                    pane.focus.focus(window);
                    cx.notify();
                }
            }))
    }

    pub(super) fn settings(&self, cx: &Context<Self>) -> Menu {
        let empty = self.tabs.get(self.selected).is_none();
        self.cursor
            .menu(cx)
            .separator()
            .item(Self::clear_command(cx).disabled(empty))
            .item(
                menu_item(tt("terminal.action.copyDirectory"))
                    .disabled(empty)
                    .on_click(cx.listener(|pane, _, window, cx| {
                        if let Some(tab) = pane.tabs.get(pane.selected) {
                            cx.write_to_clipboard(ClipboardItem::new_string(tab.info.cwd.clone()));
                            pane.focus.focus(window);
                        }
                    })),
            )
            .item(
                menu_item(tt("session.terminal.kill"))
                    .danger()
                    .disabled(empty || self.busy())
                    .on_click(
                        cx.listener(|pane, _, window, cx| pane.close(pane.selected, window, cx)),
                    ),
            )
    }

    pub(super) fn screen_menu(&self, tab: &Tab, window: &Window, cx: &Context<Self>) -> Div {
        let grid = tab.parser.screen();
        let mut popup = menu("terminal-context", self.viewport(tab, window, cx))
            .context()
            .disabled(grid.mouse_protocol_mode() != vt100::MouseProtocolMode::None);
        if let Some(text) = tab.selection.text(grid) {
            let copy = text.clone();
            popup = popup
                .item(
                    menu_item(tt("common.action.copySelection"))
                        .icon("copy")
                        .on_click(cx.listener(move |pane, _, window, cx| {
                            cx.write_to_clipboard(ClipboardItem::new_string(copy.clone()));
                            pane.focus.focus(window);
                        })),
                )
                .item(
                    menu_item(tt("composer.action.addToPrompt"))
                        .icon("plus")
                        .on_click(cx.listener(move |pane, _, window, cx| {
                            pane.ctx.append_draft(&text, window, cx)
                        })),
                );
        } else {
            popup = popup.item(
                menu_item(tt("terminal.action.copyOutput"))
                    .icon("copy")
                    .on_click(cx.listener(|pane, _, window, cx| {
                        if let Some(tab) = pane.tabs.get(pane.selected) {
                            cx.write_to_clipboard(ClipboardItem::new_string(
                                tab.parser.screen().contents(),
                            ));
                            pane.focus.focus(window);
                        }
                    })),
            );
        }
        if tab.info.running {
            popup = popup.item(
                menu_item(tt("common.action.paste"))
                    .icon("clipboard")
                    .disabled(tab.failed)
                    .on_click(cx.listener(|pane, _, window, cx| pane.paste(window, cx))),
            );
        }
        div().flex_1().min_h_0().min_w_0().overflow_hidden().child(
            popup
                .separator()
                .item(Self::clear_command(cx).icon("trash")),
        )
    }
}
