use super::*;
use harness_wire::harness::{library::v1::ProviderOptionField, vcs::v1::ListConnectionsResponse};

pub(in super::super) const HOST_KEY: &str = "vcs_connection_id";

pub(super) fn visible(
    provider: &TrackerCapabilities,
    scope: TrackerConnectionScope,
) -> impl Iterator<Item = &ProviderOptionField> {
    provider.option_fields.iter().filter(move |field| {
        scope == TrackerConnectionScope::Admin
            || !matches!(field.key.as_str(), HOST_KEY | "vcs_owner")
    })
}

fn choices<'a>(
    option: &'a ProviderOptionField,
    hosts: Option<&'a ListConnectionsResponse>,
    current: &'a str,
) -> Vec<(&'a str, &'a str)> {
    let mut choices: Vec<_> = if let Some(hosts) = hosts.filter(|_| option.key == HOST_KEY) {
        hosts
            .connections
            .iter()
            .map(|host| {
                let label = if host.display_name.is_empty() {
                    &host.base_url
                } else {
                    &host.display_name
                };
                (host.id.as_str(), label.as_str())
            })
            .collect()
    } else {
        option
            .allowed_values
            .iter()
            .map(|value| (value.as_str(), value.as_str()))
            .collect()
    };
    // Without directory access administrators can still type the connection ID.
    if choices.is_empty() {
        return choices;
    }
    if !current.is_empty() && !choices.iter().any(|(value, _)| *value == current) {
        choices.push((current, current));
    }
    if !option.required {
        choices.insert(0, ("", tt("common.option.default")));
    }
    choices
}

impl Editor {
    pub(super) fn options(
        &self,
        mut content: Div,
        hosts: Option<&ListConnectionsResponse>,
        theme: Theme,
        cx: &Context<Trackers>,
    ) -> Div {
        for (i, (option, field)) in visible(&self.provider, self.scope)
            .zip(&self.options)
            .enumerate()
        {
            let selected = field.read(cx).value();
            let values = choices(option, hosts, selected);
            if values.is_empty() {
                content = content.child(pane::field(option.label.clone(), field.clone(), theme));
            } else {
                let mut controls = row().flex_wrap().gap(px(4.));
                for (n, (value, label)) in values.into_iter().enumerate() {
                    let value = value.to_owned();
                    controls = controls.child(
                        button(
                            (gpui::SharedString::from(format!("tracker-option-{i}")), n),
                            label.to_owned(),
                            theme,
                        )
                        .selected(selected == value)
                        .on_click(cx.listener(
                            move |this, _, window, cx| {
                                if let Some(editor) = &this.editor {
                                    editor.options[i].update(cx, |input, cx| {
                                        input.set_value(value.clone(), window, cx)
                                    });
                                    this.edited(cx);
                                }
                            },
                        )),
                    );
                }
                content = content.child(pane::field(option.label.clone(), controls, theme));
            }
            if !option.help.is_empty() {
                content = content.child(div().text_color(theme.muted).child(option.help.clone()));
            }
        }
        content
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use harness_wire::harness::vcs::v1::Connection;

    #[test]
    fn device_login_uses_local_tools_without_server_options() {
        let provider = TrackerCapabilities {
            option_fields: [HOST_KEY, "vcs_owner", "org_id"]
                .into_iter()
                .map(|key| ProviderOptionField {
                    key: key.into(),
                    ..Default::default()
                })
                .collect(),
            ..Default::default()
        };
        assert_eq!(
            visible(&provider, TrackerConnectionScope::Device)
                .map(|field| field.key.as_str())
                .collect::<Vec<_>>(),
            ["org_id"]
        );
        assert_eq!(visible(&provider, TrackerConnectionScope::Admin).count(), 3);
    }

    #[test]
    fn keep_unlisted_hosts_and_offer_manual_entry_when_unavailable() {
        let option = ProviderOptionField {
            key: HOST_KEY.into(),
            required: true,
            ..Default::default()
        };
        let hosts = ListConnectionsResponse {
            connections: vec![Connection {
                id: "a".into(),
                display_name: "Team".into(),
                ..Default::default()
            }],
        };
        assert_eq!(
            choices(&option, Some(&hosts), "old"),
            [("a", "Team"), ("old", "old")]
        );
        assert!(choices(&option, None, "old").is_empty());
    }
}
