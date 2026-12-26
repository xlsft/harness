use gpui::{Context, Div, Rgba, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{
    Theme, copy_button, icon, icon_button, menu, menu_item, mono, pane, row, tooltip,
};
use harness_wire::harness::library::v1::{
    Artifact, ArtifactKind, GetArtifactRequest, GetArtifactResponse,
};

use super::{
    Gallery,
    actions::share_link,
    artifact_appearance,
    catalog::{author, time_ago},
    download::selected,
    file_label,
};

impl Gallery {
    pub(super) fn viewer(
        &self,
        request: &GetArtifactRequest,
        theme: Theme,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let frame = pane::frame(theme);
        let header = pane::toolbar(theme).child(
            icon_button("back", "arrow-left", tt("common.action.back"), theme)
                .disabled(self.busy())
                .on_click(cx.listener(|this, _, _, cx| this.select(None, cx))),
        );
        if let Some(error) = self.details.error() {
            return frame.child(header).child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.select(this.selection.clone(), cx)),
            ));
        }
        let Some(details) = self.details.data() else {
            return frame.child(header).child(pane::loading(theme));
        };
        let Some(item) = details.artifact.as_ref() else {
            return frame
                .child(header)
                .child(pane::error(tt("artifacts.error.open"), theme));
        };
        let (_, glyph, color) = artifact_appearance(item.kind(), theme);
        let latest = request.version == 0;
        let busy = self.busy();
        let id = item.id.clone();
        let open_id = item.id.clone();
        let header = header
            .child(
                row()
                    .size(px(24.))
                    .flex_none()
                    .justify_center()
                    .bg(Rgba { a: 0.1, ..color })
                    .child(icon(glyph, 14., color)),
            )
            .child(
                div()
                    .id("title")
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .text_size(px(13.5))
                    .text_color(theme.strong)
                    .tooltip(tooltip(item.title.clone()))
                    .child(item.title.clone()),
            )
            .when_some(author(item), |header, name| {
                header.child(
                    div()
                        .truncate()
                        .min_w_0()
                        .text_size(px(11.5))
                        .text_color(theme.muted)
                        .child(format_tt("artifacts.author.byline", &[&name])),
                )
            })
            .when_some(share_link(item), |header, link| {
                let link = link.to_owned();
                header.child(copy_button(
                    "share",
                    "link",
                    tt("common.action.copyLink"),
                    theme,
                    move || link.clone(),
                ))
            })
            .child(
                icon_button("download", "download", tt("common.action.download"), theme)
                    .disabled(busy || selected(details, request.version).is_none())
                    .on_click(cx.listener(move |this, _, _, cx| this.download(&id, cx))),
            )
            .when(latest, |header| {
                header.child(
                    icon_button("open", "external", tt("common.action.openInBrowser"), theme)
                        .disabled(busy)
                        .on_click(
                            cx.listener(move |this, _, _, cx| this.open_browser(&open_id, cx)),
                        ),
                )
            })
            .when(item.mine, |header| {
                header.child(self.actions(item, theme, cx))
            });
        let frame = frame.child(header).children(self.feedback(theme));
        if busy {
            return frame.child(pane::loading(theme));
        }
        let mut body = pane::body("artifact-viewer", theme);
        if details.versions.len() > 1 {
            body = body.child(self.versions(details, item, request, theme, cx));
        }
        if self.image.loading() {
            return frame.child(body.child(pane::loading(theme)));
        }
        if let Some(message) = self.image.error() {
            return frame.child(body.child(pane::retry(
                message.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load_image(cx)),
            )));
        }
        if let Some(bytes) = self.image.data() {
            let media = if item.kind() == ArtifactKind::Page {
                "image/jpeg"
            } else {
                selected(details, request.version)
                    .and_then(|version| version.r#ref.as_ref())
                    .map_or("", |file| file.media_type.as_str())
            };
            return frame.child(body.child(
                harness_ui::Previews::default().render(0, media, bytes, theme, window, cx),
            ));
        }
        if !details.text.is_empty() && item.kind() == ArtifactKind::Markdown {
            return frame.child(body.px(px(24.)).py(px(16.)).child(harness_markdown::blocks(
                "artifact-markdown",
                &details.text,
                &theme,
            )));
        }
        if !details.text.is_empty() && item.kind() == ArtifactKind::Text {
            return frame.child(
                body.p(px(16.)).child(
                    div()
                        .font_family(mono(cx))
                        .text_size(px(12.))
                        .child(details.text.clone()),
                ),
            );
        }
        let selected = selected(details, request.version);
        frame.child(body.child(pane::empty(
            glyph,
            file_label(selected, true).unwrap_or_else(|| item.title.clone()),
            if latest {
                tt("common.action.openInBrowser")
            } else {
                tt("artifacts.viewer.noTextPreview")
            },
            theme,
        )))
    }

    fn versions(
        &self,
        details: &GetArtifactResponse,
        item: &Artifact,
        request: &GetArtifactRequest,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> impl IntoElement {
        let current = item.current.as_ref().map_or(0, |version| version.number);
        let selected = if request.version == 0 {
            current
        } else {
            request.version
        };
        let trigger = row()
            .gap(px(6.))
            .child(format_tt("artifacts.viewer.version", &[&selected]))
            .child(icon("down", 12., theme.muted));
        menu("versions", trigger, theme)
            .disabled(self.editor.is_some())
            .items(details.versions.iter().map(|version| {
                let number = version.number;
                let id = item.id.clone();
                menu_item(format_tt("artifacts.viewer.version", &[&number]))
                    .selected(number == selected)
                    .description(time_ago(&version.created_at))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.select(
                            Some(GetArtifactRequest {
                                id: id.clone(),
                                version: if current == number { 0 } else { number },
                            }),
                            cx,
                        )
                    }))
            }))
    }
}
