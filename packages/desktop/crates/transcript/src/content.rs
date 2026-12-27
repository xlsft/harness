use gpui::{Div, Rgba, div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, column, icon, row};
use harness_wire::harness::agent::v1::{
    AssistantMessage, notice, session_event::Event, turn_finished,
};

use harness_workspace::tokens;

fn notice_line(name: &'static str, color: Rgba, text: impl Into<gpui::SharedString>) -> Div {
    row()
        .items_start()
        .gap(px(8.))
        .text_size(px(12.))
        .line_height(px(18.))
        .text_color(color)
        .child(div().flex_none().pt(px(2.)).child(icon(name, 14., color)))
        .child(div().flex_1().min_w_0().child(text.into()))
}

pub(super) fn warning(text: String) -> Div {
    let theme = Theme::current();

    notice_line("alert", theme.warn, text)
}

pub(super) fn metadata(message: &AssistantMessage) -> String {
    let mut label = message.model.clone();
    if let Some(usage) = &message.usage {
        let input = usage
            .input_tokens
            .saturating_add(usage.cache_read_input_tokens)
            .saturating_add(usage.cache_creation_input_tokens);
        if input != 0 || usage.output_tokens != 0 {
            if !label.is_empty() {
                label.push_str(" · ");
            }
            label.push_str(&format_tt(
                "transcript.turn.tokenUsage",
                &[&tokens(input), &tokens(usage.output_tokens)],
            ));
        }
    }
    label
}

fn message(title: &'static str) -> Div {
    let theme = Theme::current();

    column()
        .w_full()
        .gap_1()
        .child(div().text_xs().text_color(theme.muted).child(title))
}

pub(super) fn event(index: usize, event: Option<&Event>, cache: &crate::cache::Cache) -> Div {
    let theme = Theme::current();

    match event {
        Some(Event::SlashCommandResult(result)) if result.is_error => warning(result.text.clone()),
        Some(Event::SlashCommandResult(result)) => {
            notice_line("info", theme.muted, result.text.clone())
        }
        Some(Event::SkillInvoked(skill)) => {
            let mut label = format_tt("transcript.command.started", &[&skill.name]);
            let mut details = Vec::new();
            if !matches!(skill.source.as_str(), "" | "builtin") {
                details.push(harness_workspace::slash::source(&skill.source).to_owned());
            }
            if !skill.model.is_empty() {
                details.push(format_tt("transcript.command.model", &[&skill.model]));
            }
            if !skill.agent_id.is_empty() {
                details.push(tt("transcript.command.subagent").to_owned());
            }
            if !details.is_empty() {
                label.push_str(&format!(" ({})", details.join(", ")));
            }
            notice_line("info", theme.muted, label)
        }
        Some(Event::Notice(notice)) => match notice.level() {
            notice::Level::Warning => warning(notice.text.clone()),
            notice::Level::Error => notice_line("warn", theme.bad, notice.text.clone()),
            _ => notice_line("info", theme.muted, notice.text.clone()),
        },
        Some(Event::TurnFinished(turn)) if turn.result() == turn_finished::Result::Interrupted => {
            notice_line("interrupt", theme.muted, tt("common.status.interrupted"))
        }
        Some(Event::TurnFinished(_)) => {
            notice_line("warn", theme.bad, tt("transcript.turn.failed"))
        }
        Some(Event::PermissionRequest(request)) => message(tt("transcript.prompt.permission"))
            .child(request.tool_name.clone())
            .child(request.reason.clone()),
        Some(Event::Question(question)) => message(tt("transcript.prompt.question"))
            .children(question.items.iter().map(|item| item.question.clone())),
        Some(Event::PlanProposed(plan)) => message(tt("common.label.plan")).child(
            cache
                .markdown(index, 0, &plan.plan)
                .render(("plan", index), None),
        ),
        Some(Event::Rewound(_)) => {
            notice_line("history", theme.muted, tt("transcript.event.rewound"))
        }
        _ => div(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn metadata_uses_only_reported_counts_including_cached_input() {
        let mut message = AssistantMessage {
            model: "model".into(),
            ..Default::default()
        };
        assert_eq!(metadata(&message), "model");
        message.usage = Some(harness_wire::harness::llm::v1::Usage {
            input_tokens: 1200,
            cache_read_input_tokens: 6000,
            cache_creation_input_tokens: 1200,
            output_tokens: 95,
        });
        assert_eq!(metadata(&message), "model · 8.4k in · 95 out");
        assert_eq!(tokens(61_550), "62k");
        assert_eq!(tokens(1_000_000), "1M");
    }
}
