//! The session owns one ordered split tree. Tabs are its leaves in reading order.
use super::{MIN_PANE_WIDTH, Pane};
use gpui::{Bounds, Pixels, Point, px};

#[derive(Clone, Copy, PartialEq, Debug)]
pub(super) enum Region {
    Left,
    Right,
    Top,
    Bottom,
    Center,
}

impl Region {
    pub fn at(bounds: Bounds<Pixels>, position: Point<Pixels>) -> Self {
        let x = (position.x - bounds.origin.x) / bounds.size.width;
        let y = (position.y - bounds.origin.y) / bounds.size.height;
        [
            (Self::Left, x),
            (Self::Right, 1. - x),
            (Self::Top, y),
            (Self::Bottom, 1. - y),
        ]
        .into_iter()
        .filter(|(_, distance)| *distance < 0.3)
        .min_by(|a, b| a.1.total_cmp(&b.1))
        .map_or(Self::Center, |(region, _)| region)
    }
}

pub(super) enum Tree {
    Leaf(Pane),
    Split {
        row: bool,
        share: f32,
        first: Box<Self>,
        second: Box<Self>,
    },
}

impl Tree {
    fn pair(first: Self, second: Self, row: bool) -> Self {
        let a = first.span(row);
        let b = second.span(row);
        Self::Split {
            row,
            share: a / (a + b),
            first: Box::new(first),
            second: Box::new(second),
        }
    }

    fn span(&self, horizontal: bool) -> f32 {
        match self {
            Self::Leaf(_) => 1.,
            Self::Split {
                row, first, second, ..
            } => {
                let a = first.span(horizontal);
                let b = second.span(horizontal);
                if *row == horizontal { a + b } else { a.max(b) }
            }
        }
    }

    pub fn append(self, pane: Pane, width: Pixels) -> Self {
        if px((self.span(true) + 1.) * MIN_PANE_WIDTH) <= width {
            return Self::pair(self, Self::Leaf(pane), true);
        }
        // Keep the existing columns and stack beneath the rightmost one.
        match self {
            Self::Split {
                row: true,
                first,
                second,
                share,
            } => Self::Split {
                row: true,
                first,
                second: Box::new(second.append(pane, px(0.))),
                share,
            },
            _ => Self::pair(self, Self::Leaf(pane), false),
        }
    }

    pub fn collect(&self, tabs: &mut Vec<Pane>) {
        match self {
            Self::Leaf(pane) => tabs.push(*pane),
            Self::Split { first, second, .. } => {
                first.collect(tabs);
                second.collect(tabs);
            }
        }
    }

    pub fn remove(self, pane: Pane) -> Option<Self> {
        match self {
            Self::Leaf(id) => (id != pane).then_some(self),
            Self::Split {
                first,
                second,
                share,
                row,
            } => match (first.remove(pane), second.remove(pane)) {
                (Some(a), Some(b)) => Some(Self::Split {
                    first: Box::new(a),
                    second: Box::new(b),
                    share,
                    row,
                }),
                (a, b) => a.or(b),
            },
        }
    }

    pub fn map(&mut self, replace: &mut impl FnMut(Pane) -> Self) {
        match self {
            Self::Leaf(pane) => *self = replace(*pane),
            Self::Split { first, second, .. } => {
                first.map(replace);
                second.map(replace);
            }
        }
    }

    pub fn place(self, source: Pane, target: Pane, region: Region) -> Self {
        if region == Region::Center {
            let mut tree = self;
            tree.map(&mut |id| {
                Self::Leaf(if id == source {
                    target
                } else if id == target {
                    source
                } else {
                    id
                })
            });
            return tree;
        }
        let mut tree = self.remove(source).expect("distinct target remains");
        tree.map(&mut |id| {
            if id != target {
                return Self::Leaf(id);
            }
            let row = matches!(region, Region::Left | Region::Right);
            let (a, b) = if matches!(region, Region::Top | Region::Left) {
                (source, target)
            } else {
                (target, source)
            };
            Self::pair(Self::Leaf(a), Self::Leaf(b), row)
        });
        tree
    }

    // The root is 1. Appending a 0 or 1 bit identifies its first or second child.
    pub fn resize(&mut self, path: usize, value: f32) {
        let mut node = self;
        for shift in (0..path.ilog2()).rev() {
            let Self::Split { first, second, .. } = node else {
                return;
            };
            node = if path & (1 << shift) == 0 {
                first
            } else {
                second
            };
        }
        if let Self::Split { share, .. } = node {
            *share = value.clamp(0.1, 0.9);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use Pane::{Changes, Files, Tasks};
    use gpui::{point, size};

    #[test]
    fn nearest_edge_within_thirty_percent_owns_the_drop() {
        let bounds = Bounds::new(point(px(50.), px(50.)), size(px(100.), px(200.)));
        for (x, y, region) in [
            (75., 100., Region::Left),
            (80., 110., Region::Center),
            (90., 65., Region::Top),
            (145., 160., Region::Right),
            (140., 245., Region::Bottom),
        ] {
            assert_eq!(Region::at(bounds, point(px(x), px(y))), region);
        }
    }

    #[test]
    fn narrow_columns_stack_and_do_not_lose_their_sizes_on_swap() {
        let mut tree = Tree::Leaf(Tasks)
            .append(Files, px(640.))
            .append(Changes, px(640.));
        tree.resize(3, 0.8);
        tree = tree.place(Tasks, Files, Region::Center);
        let mut order = Vec::new();
        tree.collect(&mut order);
        assert_eq!(order, [Files, Tasks, Changes]);
        let Tree::Split {
            row: true, second, ..
        } = &tree
        else {
            panic!("two columns")
        };
        assert!(matches!(
            **second,
            Tree::Split {
                row: false,
                share: 0.8,
                ..
            }
        ));
        let tree = tree.remove(Tasks).unwrap();
        assert!(
            matches!(tree,Tree::Split{row:true,second,..} if matches!(*second,Tree::Leaf(Changes)))
        );
    }
}
