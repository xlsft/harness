use crate::{Transcript, timeline::Stream};
use gpui::{Context, Div, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, column, icon, icon_button, row};

impl Transcript {
    pub(super) fn streaming(&self, stream: &Stream, cx: &Context<Self>) -> Div {
        let mut body = column().id(("stream", stream.first)).w_full().gap(px(10.));
        for (&(part, thinking), text) in &stream.blocks {
            if thinking {
                body = body.child(self.thought(stream.first, part, text, true, cx));
            } else {
                body = body.child(
                    self.cache
                        .markdown(stream.first, part, text)
                        .render(("markdown", part), None),
                );
            }
        }
        div().child(body)
    }

    pub(super) fn thought(
        &self,
        event: usize,
        part: usize,
        text: &str,
        streaming: bool,
        cx: &Context<Self>,
    ) -> Div {
        let theme = Theme::current();

        let origin = self.timeline.origin(event);
        let key = (origin, part);
        let closed = self.collapsed.contains(&key);
        let label = match self.timeline.elapsed(key) {
            Some(seconds) => format_tt("transcript.thought.duration", &[&seconds]),
            None if streaming => tt("transcript.thought.active").to_owned(),
            None => tt("transcript.thought.completed").to_owned(),
        };
        let toggle = icon_button(
            ("thought", part),
            if closed { "right" } else { "down" },
            label.clone(),
        )
        .size(13.)
        .hit_size(24.)
        .on_click(cx.listener(move |this, _, _, cx| {
            let Some(index) = this.timeline.position(origin) else {
                return;
            };
            if !this.collapsed.remove(&key) {
                this.collapsed.insert(key);
            }
            this.list.splice(index..index + 1, 1);
            cx.notify();
        }));
        column()
            .w_full()
            .text_size(px(12.5))
            .text_color(theme.muted)
            .gap(px(6.))
            .child(
                row()
                    .gap(px(8.))
                    .child(icon("thinking", 14., theme.muted))
                    .child(label)
                    .child(toggle),
            )
            .when(!closed && !text.is_empty(), |view| {
                view.child(
                    div()
                        .pl(px(14.))
                        .py(px(2.))
                        .border_l_2()
                        .border_color(theme.line)
                        .line_height(px(20.))
                        .italic()
                        .child(text.to_owned()),
                )
            })
    }
}
