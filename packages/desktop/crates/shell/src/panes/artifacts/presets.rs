//! Only Page creates a draft. The five other tiles advertise upcoming formats.
use std::sync::{Arc, LazyLock};

use gpui::{
    Context, Div, Image, ImageFormat, ObjectFit, Rgba, SharedString, div, img, prelude::*, px,
};
use harness_locales::tt;
use harness_ui::{Theme, column, icon, list_action, row, tooltip};

use super::{Gallery, catalog::Grid};

static ART: LazyLock<[Arc<Image>; 6]> = LazyLock::new(|| {
    [
        include_bytes!("presets/page.svg").as_slice(),
        include_bytes!("presets/docs.svg"),
        include_bytes!("presets/sheets.svg"),
        include_bytes!("presets/slides.svg"),
        include_bytes!("presets/design.svg"),
        include_bytes!("presets/dashboard.svg"),
    ]
    .map(|bytes| Arc::new(Image::from_bytes(ImageFormat::Svg, bytes.to_vec())))
});

// Match the legacy disabled tile's grayscale and brightness filters.
fn disabled_tint(tint: Rgba) -> Rgba {
    let gray = 0.88 * (0.2126 * tint.r + 0.7152 * tint.g + 0.0722 * tint.b);
    Rgba {
        r: gray,
        g: gray,
        b: gray,
        ..tint
    }
}

impl Gallery {
    pub(super) fn presets(&self, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let grid = Grid::presets(self.width);
        let width = grid.cell;
        let inset = if width >= 256. { 10. } else { 4. };
        let tiles = [
            (
                "page",
                tt("artifacts.kind.page"),
                tt("artifacts.presets.pageHint"),
                theme.accent,
                Some("/artifact page "),
            ),
            (
                "doc",
                tt("artifacts.presets.docs"),
                tt("artifacts.presets.docsHint"),
                theme.accent,
                None,
            ),
            (
                "grid",
                tt("artifacts.presets.sheets"),
                tt("artifacts.presets.sheetsHint"),
                theme.ok,
                None,
            ),
            (
                "slides",
                tt("artifacts.presets.slides"),
                tt("artifacts.presets.slidesHint"),
                theme.orange,
                None,
            ),
            (
                "design",
                tt("artifacts.presets.design"),
                tt("artifacts.presets.designHint"),
                theme.violet,
                None,
            ),
            (
                "chart",
                tt("artifacts.presets.dashboard"),
                tt("artifacts.presets.dashboardHint"),
                theme.cyan,
                None,
            ),
        ];
        div()
            .grid()
            .grid_cols(grid.columns)
            .flex_none()
            .min_w_0()
            .gap(px(grid.gap))
            .children(tiles.into_iter().zip(ART.iter()).map(
                |((glyph, label, hint, tint, prompt), art)| {
                    let soon = prompt.is_none();
                    let tile = row()
                        .relative()
                        .justify_center()
                        .w_full()
                        .h(px(width * 8.7 / 16.))
                        .rounded(px(10.))
                        .overflow_hidden()
                        .bg(if soon { disabled_tint(tint) } else { tint })
                        .child(
                            img(art.clone())
                                .absolute()
                                .size_full()
                                .object_fit(ObjectFit::Cover)
                                .opacity(0.23),
                        )
                        .child(icon(
                            glyph,
                            (width * 0.22).clamp(24., 54.),
                            Rgba {
                                a: 0.9,
                                ..theme.on_accent
                            },
                        ))
                        .when(soon, |tile| {
                            tile.child(
                                div()
                                    .absolute()
                                    .top(px(inset))
                                    .right(px(inset))
                                    .rounded(px(4.))
                                    .border_1()
                                    .border_color(Rgba {
                                        a: 0.2,
                                        ..theme.on_accent
                                    })
                                    .bg(Rgba {
                                        a: 0.2,
                                        ..theme.ground
                                    })
                                    .px(px(6.))
                                    .py(px(2.))
                                    .text_size(px(10.))
                                    .text_color(Rgba {
                                        a: 0.8,
                                        ..theme.on_accent
                                    })
                                    .child(tt("artifacts.presets.soon")),
                            )
                        });
                    let item = column()
                        .id(SharedString::from(format!("preset-{glyph}")))
                        .min_w_0()
                        .gap(px(6.))
                        .tooltip(tooltip(hint))
                        .child(tile)
                        .child(
                            div()
                                .truncate()
                                .px(px(2.))
                                .text_size(px(12.))
                                .text_color(if soon { theme.muted } else { theme.strong })
                                .child(label),
                        );
                    if let Some(prompt) = prompt {
                        list_action(item).on_click(cx.listener(move |this, _, window, cx| {
                            this.ctx.new_draft(prompt, window, cx)
                        }))
                    } else {
                        item
                    }
                },
            ))
    }
}
