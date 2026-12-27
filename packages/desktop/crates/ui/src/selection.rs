use gpui::{HighlightStyle, Pixels, Point, TextLayout, point};

use crate::Theme;

/// Match the active theme's foreground and background for selected text.
pub fn selection_style() -> HighlightStyle {
    let theme = Theme::current();

    HighlightStyle {
        background_color: Some(theme.accent.into()),
        color: Some(theme.on_accent.into()),
        ..Default::default()
    }
}

/// Locate the nearest insertion boundary on a text layout registered during paint.
pub fn closest_index(layout: &TextLayout, position: Point<Pixels>) -> usize {
    let index = match layout.index_for_position(position) {
        Ok(index) => index,
        Err(edge) => return edge,
    };
    let Some(start) = layout.position_for_index(index) else {
        return index;
    };
    // GPUI maps a byte inside a glyph to the next glyph's leading edge. Ask the
    // layout for that edge's byte offset, including when a glyph spans many bytes.
    let Some(end) = layout.position_for_index(index + 1) else {
        return index;
    };
    let left = if end.y == start.y {
        start.x
    } else {
        layout.bounds().left()
    };
    if position.x - left <= end.x - position.x {
        return index;
    }
    layout
        .index_for_position(point(end.x, position.y))
        .unwrap_or_else(|edge| edge)
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{App, Context, Render, StyledText, TestAppContext, Window, div, prelude::*, px};

    struct Label(TextLayout);

    impl Render for Label {
        fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
            let text = StyledText::new("aéz\nword");
            self.0 = text.layout().clone();
            div().line_height(px(20.)).child(text)
        }
    }

    #[gpui::test]
    fn selection_follows_glyph_midpoints_and_clamps_to_line_edges(cx: &mut TestAppContext) {
        let (label, cx) = cx.add_window_view(|_, _| Label(TextLayout::default()));
        cx.run_until_parked();
        cx.update(|_, cx: &mut App| {
            let layout = &label.read(cx).0;
            let start = layout.position_for_index(1).unwrap();
            let end = layout.position_for_index(3).unwrap();
            let width = end.x - start.x;
            let hit = |x, y| closest_index(layout, point(x, y));
            assert_eq!(hit(start.x + width * 0.25, start.y + px(5.)), 1);
            assert_eq!(hit(start.x + width * 0.75, start.y + px(5.)), 3);
            assert_eq!(hit(px(500.), start.y + px(5.)), 4);
            assert_eq!(hit(px(-1.), start.y + px(25.)), 5);
            assert_eq!(hit(px(500.), start.y + px(100.)), 9);
        });
    }
}
