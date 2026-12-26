use super::Account;
use crate::preferences::LocaleWriter;
use gpui::{Context, Div, prelude::*, px};
use harness_locales::{SUPPORTED, locale, native_name, set_locale, tt};
use harness_ui::{Theme, column, menu_item, pane};

impl Account {
    fn choose_locale(&mut self, tag: &'static str, cx: &mut Context<Self>) {
        if self.language_save.loading() || tag == locale() {
            return;
        }
        let writer = cx.try_global::<LocaleWriter>().map(|writer| writer.0);
        let write = cx.background_executor().spawn(async move {
            if let Some(save) = writer
                && save(tag).is_ok()
            {
                return Ok(());
            }
            Err(tt("settings.language.saveError").into())
        });
        self.language_save.load_then(
            cx,
            |this| &mut this.language_save,
            write,
            move |_, cx| {
                if set_locale(tag) {
                    cx.set_global(crate::LanguageChanged);
                    cx.refresh_windows();
                }
            },
        );
    }

    pub(super) fn language(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let choices = SUPPORTED.iter().map(|&tag| {
            menu_item(native_name(tag))
                .selected(locale() == tag)
                .on_click(cx.listener(move |this, _, _, cx| this.choose_locale(tag, cx)))
        });
        column()
            .gap(px(8.))
            .child(pane::setting(
                tt("settings.language.label"),
                pane::select_menu("settings-language", native_name(locale()), theme)
                    .disabled(self.language_save.loading())
                    .items(choices),
                theme,
            ))
            .when(self.language_save.loading(), |body| {
                body.child(pane::loading(theme))
            })
            .when_some(self.language_save.error(), |body, error| {
                body.child(pane::error(error.to_owned(), theme))
            })
    }
}
