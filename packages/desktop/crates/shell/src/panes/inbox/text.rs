use harness_locales::{format_tt, tt};
use harness_wire::harness::agent::v1::{InboxGroup, InboxItem, SubagentState, inbox_request::Kind};

pub(super) fn group_title(group: InboxGroup) -> &'static str {
    match group {
        InboxGroup::NeedsInput => tt("Needs you"),
        InboxGroup::Failed => tt("Failed"),
        InboxGroup::Finished => tt("Finished"),
        InboxGroup::Running => tt("Running"),
        InboxGroup::Unspecified => "",
    }
}

pub(super) fn device(item: &InboxItem) -> String {
    let name = if !item.remote {
        tt("This computer")
    } else if item.device_name.is_empty() {
        tt("Remote computer")
    } else {
        &item.device_name
    };
    if item.device_online == Some(false) {
        return format_tt("{0}, offline", &[&name]);
    }
    if !item.open {
        return format_tt("{0}, closed", &[&name]);
    }
    name.to_owned()
}

pub(super) fn line(item: &InboxItem) -> String {
    if let Some(request) = item.requests.first() {
        return match request.kind() {
            Kind::Permission => {
                format_tt("Allow {0}: {1}", &[&request.tool_name, &request.summary])
            }
            Kind::Question => request.questions.first().map_or_else(
                || tt("A question").into(),
                |question| question.question.clone(),
            ),
            Kind::Plan => tt("A plan to approve").into(),
            Kind::ProjectRun => format_tt("Project run paused: {0}", &[&request.summary]),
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
        return tt("Working").into();
    }
    item.agents
        .iter()
        .find(|agent| agent.state() == SubagentState::Running)
        .map(|agent| format_tt("Agent {0} running", &[&agent.name]))
        .unwrap_or_default()
}

fn failure(message: &str) -> &str {
    let lower = message.to_ascii_lowercase();
    if lower.contains("invalid x-api-key") || lower.contains("upstream rejected credentials") {
        return tt("The provider rejected the credentials.");
    }
    if lower.contains("resolves to blocked address") {
        return tt("The provider address is blocked by the network policy.");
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
            tt("Session failed")
        } else {
            detail
        };
    }
    message
}
