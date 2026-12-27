//! Only displayed text may become an external link; escape sequences cannot provide the target.
use super::mouse::Cell;
use harness_links::browser_address;
use vt100::Screen;

#[derive(Clone, PartialEq)]
pub(super) struct Link {
    start: Cell,
    end: Cell,
    pub(super) address: String,
}

impl Link {
    pub(super) fn contains(&self, cell: Cell) -> bool {
        (self.start..=self.end).contains(&cell)
    }

    pub(super) fn at(grid: &Screen, cell: Cell) -> Option<Self> {
        let (rows, cols) = grid.size();
        let (mut row, mut col) = cell;
        // Walk only the token under the pointer, following soft wraps but never newlines.
        let separator = |r, c| {
            grid.cell(r, c).is_none_or(|item| {
                !item.is_wide_continuation()
                    && (!item.has_contents()
                        || item.contents().chars().any(|ch| {
                            ch.is_whitespace() || matches!(ch, '<' | '>' | '"' | '\'' | '`')
                        }))
            })
        };
        if separator(row, col) {
            return None;
        }
        const LIMIT: usize = 4096;
        for _ in 0..LIMIT {
            let previous = if col > 0 {
                (row, col - 1)
            } else if row > 0 && grid.row_wrapped(row - 1) {
                (row - 1, cols.get() - 1)
            } else {
                break;
            };
            if separator(previous.0, previous.1) {
                break;
            }
            (row, col) = previous;
        }
        let mut text = String::new();
        let mut cells = Vec::new();
        while !separator(row, col) {
            if text.len() >= LIMIT {
                return None;
            }
            let item = grid.cell(row, col)?;
            cells.extend(std::iter::repeat_n((row, col), item.contents().len()));
            text.push_str(item.contents());
            col += 1;
            if col == cols.get() {
                if !grid.row_wrapped(row) || row + 1 >= rows.get() {
                    break;
                }
                row += 1;
                col = 0;
            }
        }
        let token = text.trim_start_matches(['(', '[', '{']);
        let start = text.len() - token.len();
        let mut address = token.trim_end_matches(['.', ',', ';', ':', '!', '?']);
        for (left, right) in [('(', ')'), ('[', ']'), ('{', '}')] {
            if address.ends_with(right)
                && address.matches(right).count() > address.matches(left).count()
            {
                address = &address[..address.len() - 1];
            }
        }
        if !browser_address(address) {
            return None;
        }
        let link = Self {
            start: *cells.get(start)?,
            end: *cells.get(start + address.len() - 1)?,
            address: address.into(),
        };
        link.contains(cell).then_some(link)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn valid_urls_may_wrap_and_include_balanced_parentheses() {
        let mut parser = vt100::Parser::new(4.try_into().unwrap(), 16.try_into().unwrap(), 0);
        parser.process("中 (https://example.com/a(b)).".as_bytes());
        let link = Link::at(parser.screen(), (1, 1)).unwrap();
        assert_eq!(link.address, "https://example.com/a(b)");
        assert!(link.contains((0, 4)));
        assert!(!link.contains((0, 3)));
        assert!(Link::at(parser.screen(), (0, 3)).is_none());
    }

    #[test]
    fn credential_targets_and_other_schemes_cannot_launch() {
        for target in [
            "https://user@host/",
            "javascript:alert(1)",
            "file:///tmp/f",
            "harness://new",
        ] {
            let mut parser = vt100::Parser::default();
            parser.process(target.as_bytes());
            assert!(Link::at(parser.screen(), (0, 4)).is_none());
        }
    }
}
