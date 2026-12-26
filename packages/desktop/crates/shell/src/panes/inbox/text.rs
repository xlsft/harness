use harness_locales::{format_tt, tt};
use harness_wire::harness::agent::v1::{InboxGroup, InboxItem, SubagentState, inbox_request::Kind};

pub(super) fn group_title(group: InboxGroup) -> &'static str {
    match group {
        InboxGroup::NeedsInput => tt("inbox.group.needsInput"),
        InboxGroup::Failed => tt("common.status.failed"),
        InboxGroup::Finished => tt("common.status.finished"),
        InboxGroup::Running => tt("common.status.running"),
        InboxGroup::Unspecified => "",
    }
}

pub(super) fn device(item: &InboxItem) -> String {
    let name = if !item.remote {
        tt("host.label.local")
    } else if item.device_name.is_empty() {
        tt("inbox.remoteDevice")
    } else {
        &item.device_name
    };
    if item.device_online == Some(false) {
        return format_tt("inbox.device.offline", &[&name]);
    }
    if !item.open {
        return format_tt("inbox.session.closed", &[&name]);
    }
    name.to_owned()
}

pub(super) fn line(item: &InboxItem) -> String {
    if let Some(request) = item.requests.first() {
        return match request.kind() {
            Kind::Permission => format_tt(
                "inbox.request.permission",
                &[&request.tool_name, &request.summary],
            ),
            Kind::Question => request.questions.first().map_or_else(
                || tt("inbox.request.questionFallback").into(),
                |question| question.question.clone(),
            ),
            Kind::Plan => tt("inbox.request.planApproval").into(),
            Kind::ProjectRun => format_tt("inbox.status.projectPaused", &[&request.summary]),
            Kind::Unspecified => String::new(),
        };
    }
    if !item.error.is_empty() {
        return failure(&item.error).to_owned();
    }
    if !item.report.is_empty() {
        return item.report.clone();
    }
    if item.working {
        return tt("common.status.working").into();
    }
    item.agents
        .iter()
        .find(|agent| agent.state() == SubagentState::Running)
        .map(|agent| format_tt("inbox.status.agentRunning", &[&agent.name]))
        .unwrap_or_default()
}

fn failure(message: &str) -> &str {
    let lower = message.to_ascii_lowercase();
    if lower.contains("invalid x-api-key") || lower.contains("upstream rejected credentials") {
        return tt("providers.error.credentialsRejected");
    }
    if lower.contains("resolves to blocked address") {
        return tt("providers.error.networkPolicy");
    }
    if let Some(suffix) = lower.strip_prefix("harness server error ")
        && let Some((code, reason)) = suffix.split_once(' ')
        && !code.is_empty()
        && code.bytes().all(|b| b.is_ascii_digit())
        && let Some(rest) = reason
            .strip_prefix('(')
            .and_then(|text| text.split_once("):").map(|(_, rest)| rest))
            .or_else(|| reason.strip_prefix(':'))
    {
        let detail = message[message.len() - rest.len()..].trim_start();
        return if detail.is_empty() {
            tt("inbox.status.sessionFailed")
        } else {
            detail
        };
    }
    message
}
