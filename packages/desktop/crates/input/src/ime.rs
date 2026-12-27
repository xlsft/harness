use crate::{TextInput, buffer::bytes};
use gpui::{Bounds, Context, EntityInputHandler, Pixels, Point, UTF16Selection, Window, px, size};
use std::ops::Range;

impl EntityInputHandler for TextInput {
    fn text_for_range(
        &mut self,
        range: Range<usize>,
        adjusted: &mut Option<Range<usize>>,
        _: &mut Window,
        _: &mut Context<Self>,
    ) -> Option<String> {
        if self.masked {
            return None;
        }
        let range = bytes(self.value(), range);
        *adjusted = Some(self.buffer.utf16(range.clone()));
        Some(self.value()[range].to_owned())
    }

    fn selected_text_range(
        &mut self,
        _: bool,
        _: &mut Window,
        _: &mut Context<Self>,
    ) -> Option<UTF16Selection> {
        Some(UTF16Selection {
            range: self.buffer.utf16(self.buffer.selection()),
            reversed: self.buffer.head < self.buffer.anchor,
        })
    }

    fn marked_text_range(&self, _: &mut Window, _: &mut Context<Self>) -> Option<Range<usize>> {
        self.buffer
            .marked
            .clone()
            .map(|span| self.buffer.utf16(span))
    }

    fn unmark_text(&mut self, _: &mut Window, cx: &mut Context<Self>) {
        if self.composing() {
            self.buffer.unmark();
            self.changed(cx);
        }
    }

    fn replace_text_in_range(
        &mut self,
        range: Option<Range<usize>>,
        text: &str,
        _: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let target = range.map(|r| bytes(self.value(), r));
        self.buffer.replace(target, &self.normalize(text));
        self.changed(cx);
    }

    fn replace_and_mark_text_in_range(
        &mut self,
        range: Option<Range<usize>>,
        text: &str,
        selection: Option<Range<usize>>,
        _: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let target = range.map(|r| bytes(self.value(), r));
        // The platform indexes the incoming UTF-16, before CRLF pairs collapse.
        let selection = selection.map(|selection| {
            if !text.contains("\r\n") {
                return selection;
            }
            let span = bytes(text, selection);
            let units = |end| self.normalize(&text[..end]).encode_utf16().count();
            units(span.start)..units(span.end)
        });
        self.buffer
            .compose(target, &self.normalize(text), selection);
        self.changed(cx);
    }

    fn bounds_for_range(
        &mut self,
        range: Range<usize>,
        _: Bounds<Pixels>,
        _: &mut Window,
        _: &mut Context<Self>,
    ) -> Option<Bounds<Pixels>> {
        let layout = self.layout.as_ref()?;
        let span = bytes(self.value(), range);
        let start = layout.position_for_index(self.display_index(span.start))?;
        let end = layout.position_for_index(self.display_index(span.end))?;
        let right = if start.y == end.y {
            end.x
        } else {
            layout.bounds().right()
        };
        Some(Bounds::new(
            start,
            size((right - start.x).max(px(1.)), layout.line_height()),
        ))
    }

    fn character_index_for_point(
        &mut self,
        point: Point<Pixels>,
        _: &mut Window,
        _: &mut Context<Self>,
    ) -> Option<usize> {
        Some(self.buffer.utf16(0..self.index(point)).end)
    }
}
