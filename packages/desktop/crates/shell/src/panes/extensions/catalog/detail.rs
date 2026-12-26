use super::super::{
    Extensions,
    inventory::{Entry, contents_text},
    operation::Change,
};
use gpui::{Context, Div, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, column, menu_item, pane};
use harness_wire::harness::{
    agent::v1::{
        ConnectorOption, DiscoverItem, ExtensionKind, GetExternalSkillRequest,
        GetExternalSkillResponse, InstallExternalSkillRequest, InstallPluginRequest,
        McpServerSource,
    },
    skills::v1::SkillAudit,
};

pub(in super::super) fn audits(items: &[SkillAudit]) -> impl Iterator<Item = String> {
    items.iter().map(|audit| {
        [
            &audit.provider,
            &audit.status,
            &audit.risk_level,
            &audit.summary,
            &audit.audited_at,
        ]
        .into_iter()
        .filter(|v| !v.is_empty())
        .map(String::as_str)
        .collect::<Vec<_>>()
        .join(" · ")
    })
}

fn installable(item: &DiscoverItem) -> bool {
    !item.installed && item.refusal.is_empty() && item.problem.is_empty()
}

fn install_skill(
    item: &DiscoverItem,
    review: &GetExternalSkillResponse,
) -> Option<InstallExternalSkillRequest> {
    (installable(item)
        && !review.installed
        && !review.files.is_empty()
        && !review.hash.is_empty()
        && !item.external_id.is_empty())
    .then(|| InstallExternalSkillRequest {
        id: item.external_id.clone(),
        hash: review.hash.clone(),
    })
}

impl Extensions {
    fn review_external(&mut self, id: String, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.catalog
            .external
            .load(cx, |this| &mut this.catalog.external, async move {
                service
                    .get_external_skill(GetExternalSkillRequest { id })
                    .await
            });
    }

    fn offer_connector(
        &mut self,
        option: &ConnectorOption,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some(server) = option.server.clone().filter(|s| s.id.is_empty()) else {
            return;
        };
        if self.save.loading() || self.form.is_some() {
            return;
        }
        let mut source = option.suggested_source();
        if source == McpServerSource::Unspecified
            || (source == McpServerSource::Org && self.catalog.admin.data() != Some(&true))
        {
            source = if option.remote {
                McpServerSource::Account
            } else {
                McpServerSource::Device
            };
        }
        self.configure(server, source, window, cx);
        if let Some(form) = &mut self.form {
            form.requirements(&option.required, window, cx);
        }
    }

    pub(super) fn catalog_item(
        &self,
        item: &DiscoverItem,
        section: &str,
        theme: Theme,
        cx: &Context<Self>,
    ) -> Div {
        let key = format!("catalog-{section}-{}", item.id);
        let selected = self.selected.as_ref() == Some(&key);
        let glyph = match item.kind() {
            ExtensionKind::Connector => "globe",
            ExtensionKind::Skill => "page",
            _ => "box",
        };
        let external_id = item.external_id.clone();
        let trigger = Entry {
            id: &key,
            title: &item.name,
            description: &item.description,
            glyph,
            selected,
        }
        .render(
            theme,
            !self.save.loading(),
            None,
            item.installed
                .then(|| div().child(tt("extensions.catalog.installed"))),
        );
        let mut view =
            column()
                .flex_none()
                .child(trigger.on_click(cx.listener(move |this, _, _, cx| {
                    if this.save.loading() {
                        return;
                    }
                    this.selected = (!selected).then(|| key.clone());
                    this.save.clear();
                    this.catalog.external.clear();
                    if !selected && !external_id.is_empty() {
                        this.review_external(external_id.clone(), cx);
                    }
                    cx.notify();
                })));
        if !selected {
            return view;
        }
        let mut details = column()
            .gap(px(6.))
            .p_2()
            .flex_none()
            .child(item.description.clone());
        for text in [
            &item.source_label,
            &item.publisher,
            &item.version,
            &item.license,
            &item.homepage,
            &item.problem,
            &item.refusal,
        ] {
            if !text.is_empty() {
                details = details.child(text.clone());
            }
        }
        if let Some(contents) = &item.contents {
            details = details.children(contents_text(contents));
        }
        if !item.external_id.is_empty() {
            return view.child(details.child(self.external_details(item, theme, cx)));
        }
        if installable(item) && !item.plugin_id.is_empty() {
            let request = InstallPluginRequest {
                spec: item.plugin_id.clone(),
                cwd: self.folder.clone(),
            };
            details = details.child(self.operations(
                &item.name,
                vec![Change::InstallPlugin(request)],
                theme,
                cx,
            ));
        }
        if installable(item) && !item.options.is_empty() {
            let expected = self.selected.clone();
            details = details.child(
                pane::select_menu("catalog-connect", tt("extensions.server.add"), theme)
                    .disabled(self.save.loading() || self.catalog.admin.loading())
                    .items(item.options.iter().map(|option| {
                        let expected = expected.clone();
                        let option = option.clone();
                        menu_item(option.label.clone())
                            .disabled(option.server.is_none())
                            .on_click(cx.listener(move |this, _, window, cx| {
                                if this.selected == expected {
                                    this.offer_connector(&option, window, cx);
                                }
                            }))
                    })),
            );
        }
        view = view.child(details);
        view
    }

    fn external_details(&self, item: &DiscoverItem, theme: Theme, cx: &Context<Self>) -> Div {
        let external = &self.catalog.external;
        if let Some(error) = external.error() {
            let id = item.external_id.clone();
            return pane::retry(
                error.to_owned(),
                theme,
                cx.listener(move |this, _, _, cx| this.review_external(id.clone(), cx)),
            );
        }
        let Some(review) = external.data() else {
            return pane::loading(theme);
        };
        let mut view = column()
            .gap(px(6.))
            .flex_none()
            .child(review.source.clone())
            .child(review.hash.clone())
            .child(review.license.clone())
            .children(audits(if review.audits.is_empty() {
                &item.audits
            } else {
                &review.audits
            }));
        for file in &review.files {
            view = view
                .child(pane::section(file.path.clone(), theme))
                .child(file.contents.clone());
        }
        if let Some(request) = install_skill(item, review) {
            view = view.child(self.operations(
                &item.name,
                vec![Change::InstallSkill(request)],
                theme,
                cx,
            ));
        }
        view
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn external_install_requires_the_shown_files_and_hash_and_respects_policy() {
        let mut item = DiscoverItem {
            external_id: "remote/skill".into(),
            ..Default::default()
        };
        let mut review = GetExternalSkillResponse {
            hash: "reviewed".into(),
            ..Default::default()
        };
        assert!(install_skill(&item, &review).is_none());
        review.files.push(Default::default());
        let request = install_skill(&item, &review).unwrap();
        assert_eq!(request.id, item.external_id);
        assert_eq!(request.hash, review.hash);
        item.refusal = "policy".into();
        assert!(install_skill(&item, &review).is_none());
        item.refusal.clear();
        review.installed = true;
        assert!(install_skill(&item, &review).is_none());
    }
}
