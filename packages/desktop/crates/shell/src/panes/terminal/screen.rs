use gpui::{FontStyle, FontWeight, HighlightStyle, Rgba, StyledText, UnderlineStyle, px, rgb};
use harness_ui::Theme;
use std::ops::Range;
use vt100::{Color, Screen};

pub(super) const FONT_SIZE: f32 = 12.5;
pub(super) const LINE_HEIGHT: f32 = FONT_SIZE * 1.2;

fn color(value: Color, fallback: Rgba, theme: Theme) -> Rgba {
    match value {
        Color::Default => fallback,
        Color::Rgb(r, g, b) => rgb(u32::from_be_bytes([0, r, g, b])),
        Color::Idx(8) => theme.dimmed,
        Color::Idx(15) => theme.strong,
        Color::Idx(index @ 0..=15) => {
            let base = [
                theme.raised,
                theme.bad,
                theme.ok,
                theme.warn,
                theme.accent,
                theme.pink,
                theme.cyan,
                theme.text,
            ][usize::from(index % 8)];
            if index >= 8 {
                base.blend(Rgba {
                    a: 0.25,
                    ..theme.strong
                })
            } else {
                base
            }
        }
        Color::Idx(index @ 16..=231) => {
            let n = index - 16;
            let channel = |v: u8| if v == 0 { 0 } else { 55 + 40 * v };
            rgb(u32::from_be_bytes([
                0,
                channel(n / 36),
                channel(n / 6 % 6),
                channel(n % 6),
            ]))
        }
        Color::Idx(index) => rgb((8 + 10 * u32::from(index - 232)) * 0x010101),
    }
}

pub(super) fn line(
    screen: &Screen,
    row: u16,
    cursor: bool,
    selection: &super::selection::Selection,
    theme: Theme,
) -> StyledText {
    let mut text = String::new();
    let mut spans: Vec<(Range<usize>, HighlightStyle)> = Vec::new();
    let cursor = (cursor && !screen.hide_cursor() && screen.scrollback() == 0)
        .then(|| screen.cursor_position());
    for col in 0..screen.size().1.get() {
        let Some(cell) = screen.cell(row, col) else {
            break;
        };
        if cell.is_wide_continuation() {
            continue;
        }
        let start = text.len();
        text.push_str(if cell.has_contents() {
            cell.contents()
        } else {
            " "
        });
        let mut fg = color(cell.fgcolor(), theme.text, theme);
        let mut bg = color(cell.bgcolor(), theme.surface, theme);
        if cell.inverse() {
            std::mem::swap(&mut fg, &mut bg);
        }
        if cursor == Some((row, col)) {
            fg = theme.surface;
            bg = theme.strong;
        }
        if selection.contains((row, col)) {
            bg = bg.blend(Rgba {
                a: 0.35,
                ..theme.accent
            });
        }
        let style = HighlightStyle {
            color: Some(fg.into()),
            background_color: (bg != theme.surface).then(|| bg.into()),
            font_weight: cell.bold().then_some(FontWeight::BOLD),
            font_style: cell.italic().then_some(FontStyle::Italic),
            underline: cell.underline().then(|| UnderlineStyle {
                thickness: px(1.),
                ..Default::default()
            }),
            fade_out: cell.dim().then_some(0.45),
            ..Default::default()
        };
        if let Some((range, previous)) = spans.last_mut()
            && *previous == style
        {
            range.end = text.len();
        } else {
            spans.push((start..text.len(), style));
        }
    }
    StyledText::new(text).with_highlights(spans)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn palette_matches_web_and_full_color_cube() {
        let theme = Theme::dark();
        assert_eq!(color(Color::Idx(1), theme.text, theme), theme.bad);
        assert_eq!(color(Color::Idx(196), theme.text, theme), rgb(0xff0000));
        assert_eq!(color(Color::Idx(255), theme.text, theme), rgb(0xeeeeee));
    }
}
