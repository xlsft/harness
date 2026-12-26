use gpui::VisualTestContext;
use harness_actions::{Call, Command, Query};
use harness_wire::harness::agent::v1::{
    AcpAgent, AcpEffort, AcpMode, AcpModel, AcpModelsStatus, ListAcpAgentsRequest,
    ListAcpAgentsResponse,
};

use super::replay::Replay;

pub fn request(app: &Replay) -> Call<ListAcpAgentsRequest, ListAcpAgentsResponse> {
    let Ok(Command::Query(Query::ListAcpAgents(call))) = app.commands.try_recv() else {
        panic!("expected an agent catalog query")
    };
    *call
}

pub fn probing(app: &Replay, cx: &mut VisualTestContext) {
    request(app)
        .reply
        .try_send(Ok(ListAcpAgentsResponse {
            agents: [
                ("demo", AcpModelsStatus::Probing),
                ("offline", AcpModelsStatus::Failed),
            ]
            .map(|(id, status)| AcpAgent {
                engine: format!("acp:{id}"),
                id: id.into(),
                name: id.into(),
                selectable: true,
                models_status: status.into(),
                ..Default::default()
            })
            .into(),
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
}

pub fn list(app: &Replay, cx: &mut VisualTestContext) {
    let call = request(app);
    assert!(!call.request.refresh);
    let agent = AcpAgent {
        engine: "acp:demo".into(),
        id: "demo".into(),
        name: "Demo agent".into(),
        installed: true,
        available: true,
        selectable: true,
        models_status: AcpModelsStatus::Ok.into(),
        models: vec![AcpModel {
            id: "local".into(),
            name: "Agent local".into(),
            ..Default::default()
        }],
        current_model_id: "local".into(),
        modes: ["review", "apply"]
            .map(|id| AcpMode {
                id: id.into(),
                name: id.into(),
                ..Default::default()
            })
            .into(),
        current_mode_id: "review".into(),
        efforts: ["light", "extended"]
            .map(|id| AcpEffort {
                id: id.into(),
                name: id.into(),
                ..Default::default()
            })
            .into(),
        default_effort_id: "light".into(),
        ..Default::default()
    };
    call.reply
        .try_send(Ok(ListAcpAgentsResponse {
            agents: vec![
                agent,
                AcpAgent {
                    engine: "acp:hidden".into(),
                    ..Default::default()
                },
            ],
            session_switch_refusal: "This session uses another engine".into(),
            ..Default::default()
        }))
        .unwrap();
    cx.run_until_parked();
}
