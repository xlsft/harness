use gpui::{Context, Div, Window, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{
    Theme, copy_button, icon, icon_button, menu, menu_item, mono, pane, row, tooltip,
};
use harness_wire::harness::library::v1::{
    Artifact, ArtifactKind, GetArtifactRequest, GetArtifactResponse,
};

use super::{Gallery, actions::share_link, artifact_appearance, download::selected, file_label};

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
            .child(icon(glyph, 14., color))
            .child(
                div()
                    .id("title")
                    .flex_1()
                    .min_w_0()
                    .truncate()
                    .text_color(theme.strong)
                    .tooltip(tooltip(item.title.clone()))
                    .child(item.title.clone()),
            )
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
        if !item.owner_name.is_empty() {
            body = body.child(pane::section(
                format_tt("artifacts.author.byline", &[&item.owner_name]),
                theme,
            ));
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
        if !details.text.is_empty() {
            if item.kind() == ArtifactKind::Markdown {
                return frame.child(body.child(harness_markdown::blocks(
                    "artifact-markdown",
                    &details.text,
                    &theme,
                )));
            }
            return frame.child(
                body.child(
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
                    .description(version.created_at.clone())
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
