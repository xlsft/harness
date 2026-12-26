use super::*;
use harness_wire::harness::llm::v1::ClassifierOverride;

fn catalog() -> Catalog {
    Catalog {
        providers: ListProvidersResponse {
            providers: vec![Provider {
                id: "judge".into(),
                scope: ProviderScope::Global.into(),
                group: "classifier".into(),
                enabled: true,
                editable: true,
                r#type: "decision-model".into(),
                models: ["a", "b", "c"]
                    .map(|name| ProviderModel {
                        id: name.into(),
                        upstream_model: format!("upstream-{name}"),
                        ..Default::default()
                    })
                    .into(),
                ..Default::default()
            }],
            can_manage_global: true,
            ..Default::default()
        },
        personal: GetMyClassifierResponse {
            mine: Some(ClassifierOverride {
                choice: Choice::Provider.into(),
                provider_id: "judge".into(),
                llm_model: "fallback".into(),
            }),
            ..Default::default()
        },
        server: Some(Classifier {
            provider_id: "old".into(),
            enabled: true,
            model: "old-model".into(),
            endpoint: "old-endpoint".into(),
            min_probability: 0.92,
            min_margin: 0.15,
            on_uncertain: "ask".into(),
            timeout_ms: 2500,
            llm_model: "fallback".into(),
        }),
    }
}

#[test]
fn choosing_rules_or_inheriting_preserves_personal_fallback() {
    let data = catalog();
    for choice in [Choice::None, Choice::Unspecified] {
        let next = data
            .personal_request(&Change::Personal(choice, "stale".into()))
            .unwrap()
            .mine
            .unwrap();
        assert_eq!(next.choice(), choice);
        assert!(next.provider_id.is_empty());
        assert_eq!(next.llm_model, "fallback");
    }
    assert_eq!(data.personal.mine.unwrap().provider_id, "judge");
}

#[test]
fn switching_provider_resets_only_provider_specific_fields() {
    let data = catalog();
    let next = data
        .server_request(&Change::Server("judge".into()))
        .unwrap()
        .classifier
        .unwrap();
    assert_eq!(
        next,
        Classifier {
            provider_id: "judge".into(),
            endpoint: String::new(),
            model: String::new(),
            ..data.server.unwrap()
        }
    );
}

#[test]
fn unprivileged_or_disabled_choices_cannot_mutate_defaults() {
    let mut data = catalog();
    data.providers.can_manage_global = false;
    assert!(
        data.server_request(&Change::ServerModel(String::new()))
            .is_none()
    );
    assert!(data.decision_request("judge", "c").is_none());
    data.providers.providers[0].enabled = false;
    assert!(
        data.personal_request(&Change::Personal(Choice::Provider, "judge".into()))
            .is_none()
    );
    assert!(
        data.personal_request(&Change::PersonalModel("a".into()))
            .is_none()
    );
}

#[test]
fn changing_decision_model_keeps_alternatives_in_order() {
    let update = catalog().decision_request("judge", "c").unwrap();
    assert_eq!(
        update,
        UpdateProviderRequest {
            id: "judge".into(),
            decision_models: Some(DecisionModels {
                ids: vec![
                    "upstream-c".into(),
                    "upstream-a".into(),
                    "upstream-b".into()
                ]
            }),
            ..Default::default()
        }
    );
}

#[test]
fn missing_server_config_uses_initial_thresholds_without_enabling_a_provider() {
    let initial = Catalog::initial_server();
    assert_eq!(initial.min_probability, 0.8);
    assert_eq!(initial.min_margin, 0.15);
    assert_eq!(initial.timeout_ms, 3000);
    assert_eq!(initial.on_uncertain, "next");
    assert!(!initial.enabled);
}
