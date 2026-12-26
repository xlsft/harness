use super::screen::LINE_HEIGHT;
use gpui::{Pixels, Point};
use vt100::Screen;

type Cell = (u16, u16);

#[derive(Default)]
pub(super) struct Selection {
    anchor: Option<Cell>,
    head: Option<Cell>,
}

impl Selection {
    pub(super) fn select(
        &mut self,
        grid: &Screen,
        position: Point<Pixels>,
        width: Pixels,
        extend: bool,
    ) {
        let (rows, cols) = grid.size();
        let row = ((f32::from(position.y) / LINE_HEIGHT) as u16).min(rows.get() - 1);
        let col = ((f32::from(position.x) / f32::from(width)).round() as u16).min(cols.get());
        let cell = (row, col);
        if !extend {
            self.anchor = Some(cell);
        }
        self.head = Some(cell);
    }

    fn range(&self) -> Option<(Cell, Cell)> {
        let (a, b) = (self.anchor?, self.head?);
        (a != b).then_some((a.min(b), a.max(b)))
    }

    pub(super) fn contains(&self, cell: Cell) -> bool {
        self.range()
            .is_some_and(|(from, to)| (from..to).contains(&cell))
    }

    pub(super) fn text(&self, grid: &Screen) -> Option<String> {
        let ((r1, c1), (r2, c2)) = self.range()?;
        let (rows, cols) = grid.size();
        if r2 >= rows.get() || c1 > cols.get() || c2 > cols.get() {
            return None;
        }
        let result = grid.contents_between(r1, c1, r2, c2);
        (!result.is_empty()).then_some(result)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use gpui::{point, px};

    #[test]
    fn dragging_backwards_collects_lines_in_display_order() {
        let mut parser = vt100::Parser::default();
        parser.process(b"first\r\nsecond");
        let mut selection = Selection::default();
        selection.select(parser.screen(), point(px(30.), px(16.)), px(10.), false);
        assert_eq!(selection.text(parser.screen()), None);
        selection.select(parser.screen(), point(px(10.), px(0.)), px(10.), true);
        assert!(selection.contains((1, 2)));
        assert!(!selection.contains((1, 3)));
        assert_eq!(
            selection.text(parser.screen()).as_deref(),
            Some("irst\nsec")
        );
    }
}
