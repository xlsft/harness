use super::*;
use crate::{
    playback,
    speech::{AutoRead, automatic, set_automatic},
};

impl Speech {
    pub(super) fn watch_playback(cx: &mut Context<Self>) {
        let id = cx.entity_id();
        cx.observe_global::<playback::Playback>(|_, cx| cx.notify())
            .detach();
        cx.observe_global::<AutoRead>(|_, cx| cx.notify()).detach();
        cx.on_release(move |_, cx| playback::close_preview(id, cx))
            .detach();
    }

    pub(super) fn playback(&self, mut body: Div, theme: Theme, cx: &Context<Self>) -> Div {
        if self.kind != Kind::Tts || !playback::available(cx) {
            return body;
        }
        let id = cx.entity_id();
        let previewing = playback::previewing(id, cx);
        if self.active().is_some() || previewing {
            let label = if previewing {
                tt("common.action.stop")
            } else {
                tt("speech.preview.action")
            };
            let disabled = !previewing
                && (self.settings.loading()
                    || !self.active().is_some_and(|p| p.available)
                    || playback::active(cx).is_some());
            let preview = button("preview-speech", label, theme)
                .disabled(disabled)
                .on_click(cx.listener(move |this, _, _, cx| {
                    if playback::previewing(id, cx) {
                        playback::close_preview(id, cx);
                    } else if let Some(tts) = this.settings.data().and_then(|s| s.tts.clone())
                        && !this.settings.loading()
                        && this.active().is_some_and(|p| p.available)
                    {
                        playback::preview(this.service.clone(), id, tts, cx);
                    }
                }));
            body = body.child(row().justify_end().child(preview));
            if let Some(message) = playback::preview_error(id, cx) {
                body = body.child(div().text_color(theme.bad).child(message.to_owned()));
            }
        }
        let label = tt("speech.automatic.label");
        body.child(pane::setting(
            label,
            pane::switch("auto-read", label, automatic(cx), theme)
                .disabled(!cx.has_global::<AutoRead>())
                .on_click(cx.listener(|this, _, _, cx| {
                    this.preference_failed = set_automatic(!automatic(cx), cx).is_err();
                    cx.notify();
                })),
            theme,
        ))
        .child(
            div()
                .text_color(theme.muted)
                .child(tt("speech.automatic.description")),
        )
        .when(self.preference_failed, |view| {
            view.child(
                div()
                    .text_color(theme.bad)
                    .child(tt("speech.automatic.error")),
            )
        })
    }
}
