use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Button, Theme, column, icon_button, row, spinner};

use super::{Clip, Shell};

impl Shell {
    pub(crate) fn dictation_button(&self, theme: Theme, cx: &Context<Self>) -> Button {
        let label = if self.dictation.request.is_none() {
            tt("Dictation is not available in this build.")
        } else if !self.can_dictate(cx) {
            tt("Busy. Try again.")
        } else {
            tt("Start dictation")
        };
        icon_button("voice", "mic", label, theme)
            .disabled(self.dictation.request.is_none() || !self.can_dictate(cx))
            .on_click(cx.listener(|this, _, _, cx| this.begin_dictation(cx)))
    }

    pub(crate) fn dictation_view(&self, field: Div, theme: Theme, cx: &Context<Self>) -> Div {
        let cancel = icon_button("cancel-dictation", "close", tt("Cancel recording"), theme)
            .on_click(cx.listener(|this, _, _, cx| {
                this.dictation.cancel();
                cx.notify();
            }));
        let field = field.gap(px(10.));
        let Some(clip) = &self.dictation.recording else {
            let label = if self.dictation.transcription.loading() {
                tt("Transcribing…")
            } else {
                tt("Starting dictation…")
            };
            return field
                .child(spinner("dictation-wait", 14., theme.muted))
                .child(div().flex_1().truncate().child(label))
                .child(cancel);
        };
        let Some(start) = clip.start else {
            return field
                .child(div().flex_1().child(tt("Waiting for microphone access…")))
                .child(cancel);
        };
        let seconds = start.elapsed().as_secs();
        field
            .border_color(theme.bad)
            .child(div().size(px(8.)).bg(theme.bad))
            .child(
                div()
                    .text_size(px(12.))
                    .text_color(theme.strong)
                    .child(format!("{}:{:02}", seconds / 60, seconds % 60)),
            )
            .child(waveform(clip, theme))
            .child(
                row()
                    .gap(px(4.))
                    .child(cancel)
                    .child(
                        icon_button(
                            "insert-dictation",
                            "check",
                            tt("Insert the text without sending"),
                            theme,
                        )
                        .on_click(cx.listener(|this, _, _, cx| this.transcribe(false, cx))),
                    )
                    .child(
                        icon_button("send-dictation", "up", tt("Send what you said"), theme)
                            .primary()
                            .on_click(cx.listener(|this, _, _, cx| this.transcribe(true, cx))),
                    ),
            )
    }

    pub(crate) fn dictation_feedback(&self, field: Div, theme: Theme) -> Div {
        let error = self
            .dictation
            .settings
            .error()
            .or(self.dictation.transcription.error());
        let Some(error) = error else { return field };
        column()
            .gap(px(6.))
            .child(div().text_color(theme.bad).child(error.to_owned()))
            .child(field)
    }
}

fn waveform(clip: &Clip, theme: Theme) -> Div {
    row()
        .flex_1()
        .min_w_0()
        .h(px(24.))
        .justify_end()
        .gap(px(2.))
        .overflow_hidden()
        .children(clip.levels.iter().map(|level| {
            div()
                .flex_none()
                .w(px(2.))
                .h(px(2. + level * 22.))
                .bg(theme.bad)
        }))
}
