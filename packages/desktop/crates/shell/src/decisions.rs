use gpui::{Context, Div, Entity, Window, div, prelude::*, px};
use harness_input::TextInput;
use harness_locales::tt;
use harness_session::Session;
use harness_ui::{Theme, button, column, panel, row};
use harness_wire::harness::agent::v1::{
    AnswerQuestionRequest, QuestionAnswer, QuestionItem, QuestionOutcome,
    RespondToPermissionRequest, RespondToPlanRequest, question_item::Type,
    respond_to_permission_request::Decision as Permission,
    respond_to_plan_request::Decision as Plan, session_event::Event,
};

use super::{Command, Shell};

pub(super) struct Decision {
    log: String,
    id: String,
    fields: Vec<Entity<TextInput>>,
    answers: Vec<QuestionAnswer>,
}

fn pending(session: &Session) -> Option<(&str, &Event)> {
    session
        .pending()
        .filter_map(|frame| {
            let event = frame.event.as_ref()?;
            let id = match event {
                Event::PermissionRequest(req) => &req.request_id,
                Event::Question(req) => &req.request_id,
                Event::PlanProposed(req) => &req.request_id,
                _ => return None,
            };
            Some((id.as_str(), event))
        })
        .min_by_key(
            |(_, event)| matches!(event, Event::Question(question) if question.non_blocking),
        )
}

fn multiple(item: &QuestionItem) -> bool {
    item.r#type() == Type::Multi || item.r#type() == Type::Unspecified && item.multi_select
}

fn validate(item: &QuestionItem, answer: &mut QuestionAnswer) -> bool {
    let n = answer.selected.len() as i32 + i32::from(!answer.text.is_empty());
    answer.skipped = n == 0 && !(multiple(item) && item.min == 0);
    if answer.skipped {
        return true;
    }
    if multiple(item) {
        return n >= item.min && (item.max <= 0 || n <= item.max);
    }
    n == 1
}

impl Shell {
    pub(super) fn sync_decision(
        &mut self,
        session: &Session,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        let Some((id, event)) = pending(session) else {
            self.decision = None;
            return;
        };
        if !session.writable()
            || self
                .decision
                .as_ref()
                .is_some_and(|d| d.id == id && d.log == session.log_id())
        {
            return;
        }
        let count = if let Event::Question(req) = event {
            req.items.len()
        } else {
            1
        };
        self.decision = Some(Decision {
            id: id.into(),
            log: session.log_id().into(),
            fields: (0..count)
                .map(|_| cx.new(|cx| TextInput::new("", window, cx)))
                .collect(),
            answers: vec![QuestionAnswer::default(); count],
        });
    }

    pub(super) fn render_decision(
        &self,
        session: &Session,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Option<Div> {
        let (id, event) = pending(session)?;
        let draft = self
            .decision
            .as_ref()
            .filter(|d| d.id == id && d.log == session.log_id())?;
        let request_id = id.to_owned();
        let session_id = session.id().to_owned();
        let card = panel(theme).p_3().gap_2();
        let body = column()
            .max_h(px(220.))
            .gap_2()
            .id(gpui::SharedString::from(id.to_owned()))
            .overflow_y_scroll();
        match event {
            Event::PermissionRequest(req) => {
                let request = RespondToPermissionRequest {
                    session_id,
                    request_id,
                    ..Default::default()
                };
                let buttons = [
                    (Permission::Deny, tt("permissions.action.deny")),
                    (Permission::Allow, tt("session.permission.allowOnce")),
                ];
                Some(
                    card.child(
                        div()
                            .text_color(theme.warn)
                            .child(tt("session.permission.title")),
                    )
                    .child(
                        body.child(req.tool_name.clone())
                            .when(!req.agent_name.is_empty(), |v| {
                                v.child(req.agent_name.clone())
                            })
                            .child(req.reason.clone())
                            .child(req.input_json.clone())
                            .children(req.risk_categories.iter().cloned()),
                    )
                    .child(
                        row()
                            .debug_selector(|| "permission-actions".into())
                            .gap_2()
                            .children(buttons.into_iter().map(|(choice, label)| {
                                let mut request = request.clone();
                                request.decision = choice as i32;
                                button(("permission", choice as usize), label, theme)
                                    .disabled(self.busy())
                                    .on_click(cx.listener(move |this, _, _, cx| {
                                        this.resolve(Command::Permission(request.clone()), cx)
                                    }))
                            })),
                    ),
                )
            }
            Event::PlanProposed(req) => {
                let request = RespondToPlanRequest {
                    session_id,
                    request_id,
                    ..Default::default()
                };
                let buttons = [
                    (Plan::KeepPlanning, tt("session.plan.continuePlanning")),
                    (Plan::ApproveManual, tt("session.plan.approveWithReview")),
                ];
                Some(
                    card.child(tt("session.plan.title"))
                        .child(
                            body.child(req.plan.clone())
                                .child(tt("session.plan.feedback"))
                                .child(draft.fields[0].clone()),
                        )
                        .child(row().flex_wrap().gap_2().children(buttons.into_iter().map(
                            |(choice, label)| {
                                let mut request = request.clone();
                                request.decision = choice as i32;
                                let field = draft.fields[0].clone();
                                button(("plan", choice as usize), label, theme)
                                    .disabled(self.busy())
                                    .on_click(cx.listener(move |this, _, _, cx| {
                                        let mut request = request.clone();
                                        if choice == Plan::KeepPlanning {
                                            request.feedback = field.read(cx).value().into();
                                        }
                                        this.resolve(Command::Plan(request), cx);
                                    }))
                            },
                        ))),
                )
            }
            Event::Question(question) => {
                let request = AnswerQuestionRequest {
                    session_id,
                    request_id,
                    outcome: QuestionOutcome::Skipped as i32,
                    ..Default::default()
                };
                Some(
                    card.child(
                        body.children(
                            question
                                .items
                                .iter()
                                .enumerate()
                                .map(|(i, item)| self.render_item(i, item, draft, theme, cx)),
                        ),
                    )
                    .child(
                        row()
                            .gap_2()
                            .child(
                                button("skip", tt("common.action.skip"), theme)
                                    .disabled(self.busy())
                                    .on_click(cx.listener(move |this, _, _, cx| {
                                        this.resolve(Command::Question(request.clone()), cx)
                                    })),
                            )
                            .child(
                                button("answer", tt("session.question.submit"), theme)
                                    .primary()
                                    .disabled(self.busy())
                                    .on_click(cx.listener(|this, _, _, cx| this.answer(cx))),
                            ),
                    ),
                )
            }
            _ => None,
        }
    }

    fn render_item(
        &self,
        i: usize,
        item: &QuestionItem,
        draft: &Decision,
        theme: Theme,
        cx: &mut Context<Self>,
    ) -> Div {
        let mut options: Vec<_> = item.options.iter().collect();
        options.sort_by_key(|option| !option.recommended);
        let text = item.allow_other || matches!(item.r#type(), Type::Text | Type::Unspecified);
        column()
            .gap_1()
            .child(item.question.clone())
            .children(options.into_iter().enumerate().map(|(j, option)| {
                let label = option.label.clone();
                let multi = multiple(item);
                let selected = draft.answers[i].selected.contains(&label);
                let action = if selected {
                    tt("common.status.selected")
                } else {
                    tt("common.action.select")
                };
                let id = (gpui::SharedString::from(format!("answer-{i}")), j);
                let field = draft.fields[i].clone();
                let control =
                    button(id, action, theme)
                        .disabled(self.busy())
                        .on_click(cx.listener(move |this, _, window, cx| {
                            let Some(draft) = &mut this.decision else {
                                return;
                            };
                            if draft.fields.get(i) != Some(&field) {
                                return;
                            }
                            let choices = &mut draft.answers[i].selected;
                            if !multi {
                                choices.clear();
                                field.update(cx, |input, cx| input.set_value("", window, cx));
                            }
                            if selected {
                                choices.retain(|choice| choice != &label);
                            } else {
                                choices.push(label.clone());
                            }
                            cx.notify();
                        }));
                row().gap_2().child(control).child(
                    column().flex_1().child(option.label.clone()).child(
                        div()
                            .text_color(theme.muted)
                            .child(option.description.clone()),
                    ),
                )
            }))
            .when(text, |view| {
                view.child(tt("session.question.answerLabel"))
                    .child(draft.fields[i].clone())
            })
    }

    fn answer(&mut self, cx: &mut Context<Self>) {
        let Some(draft) = &self.decision else { return };
        let Some(active) = &self.active else { return };
        let Ok(session) = active.read() else { return };
        let Some((id, Event::Question(question))) = pending(&session) else {
            return;
        };
        if id != draft.id || session.log_id() != draft.log || !session.writable() {
            return;
        }
        let mut request = AnswerQuestionRequest {
            session_id: session.id().to_owned(),
            request_id: id.into(),
            outcome: QuestionOutcome::Answered as i32,
            answers: draft.answers.clone(),
            ..Default::default()
        };
        for ((item, answer), field) in question
            .items
            .iter()
            .zip(&mut request.answers)
            .zip(&draft.fields)
        {
            answer.text = field.read(cx).value().trim().to_owned();
            if !validate(item, answer) {
                self.error = Some(tt("session.question.invalidSelectionCount").into());
                cx.notify();
                return;
            }
        }
        drop(session);
        self.resolve(Command::Question(request), cx);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn empty_multi_answer_is_not_skipped_unless_a_minimum_is_required() {
        let mut item = QuestionItem {
            r#type: Type::Multi as i32,
            ..Default::default()
        };
        let mut answer = QuestionAnswer::default();
        assert!(validate(&item, &mut answer));
        assert!(!answer.skipped);
        item.min = 1;
        assert!(validate(&item, &mut answer));
        assert!(answer.skipped);
    }

    #[test]
    fn free_form_answers_count_toward_server_limits_and_legacy_multi_select() {
        let item = QuestionItem {
            multi_select: true,
            min: 2,
            max: 2,
            ..Default::default()
        };
        let mut answer = QuestionAnswer {
            selected: vec!["one".into()],
            ..Default::default()
        };
        assert!(!validate(&item, &mut answer));
        answer.text = "two".into();
        assert!(validate(&item, &mut answer));
        answer.selected.push("three".into());
        assert!(!validate(&item, &mut answer));
    }
}
