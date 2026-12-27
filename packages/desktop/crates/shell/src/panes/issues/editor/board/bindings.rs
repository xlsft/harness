mod preview;
use super::{Editor, Field, Issues};
use gpui::{App, Context, Div, Window, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{button, column, menu_item, pane, row};
use harness_wire::harness::library::v1::{
    BoardScope, BoardStage, StageInput, StageOutput, StageOutputField, TrackerConnection,
    TrackerConnectionRef, TrackerConnectionScope,
};
use preview::{Mode, Preview};

const DEFAULT_INTERVAL: i32 = 300;
const INTERVAL: std::ops::RangeInclusive<i32> = 60..=86400;

pub(super) struct Stage {
    name: Field,
    bindings: Vec<Binding>,
}

enum Binding {
    Input(StageInput, Field, Field, Preview),
    Output(StageOutput, Field, Vec<(Field, Field)>, Preview),
}

fn allowed(scope: BoardScope, connection: TrackerConnectionScope) -> bool {
    connection == TrackerConnectionScope::Admin
        || (scope == BoardScope::Personal && connection == TrackerConnectionScope::Device)
}

fn reference(connection: &TrackerConnection) -> TrackerConnectionRef {
    TrackerConnectionRef {
        scope: connection.scope,
        id: connection.id.clone(),
    }
}

fn label(connection: &TrackerConnection) -> String {
    if connection.scope() == TrackerConnectionScope::Device {
        format_tt("issues.binding.device", &[&connection.name])
    } else {
        connection.name.clone()
    }
}

fn output_field(
    value: &StageOutputField,
    window: &mut Window,
    cx: &mut Context<Issues>,
) -> (Field, Field) {
    (
        Field::new(tt("issues.binding.field"), &value.name, false, window, cx),
        Field::new(tt("issues.binding.value"), &value.value, false, window, cx),
    )
}

impl Binding {
    fn input(request: &StageInput, window: &mut Window, cx: &mut Context<Issues>) -> Self {
        let seconds = if request.interval_seconds == 0 {
            DEFAULT_INTERVAL
        } else {
            request.interval_seconds
        };
        let query = Field::new(
            tt("issues.binding.query"),
            &request.query,
            false,
            window,
            cx,
        );
        let preview = Preview::new(Mode::Query, &query, cx);
        Self::Input(
            request.clone(),
            query,
            Field::new(
                tt("issues.binding.seconds"),
                &seconds.to_string(),
                false,
                window,
                cx,
            ),
            preview,
        )
    }
    fn output(
        request: &StageOutput,
        project: &Field,
        window: &mut Window,
        cx: &mut Context<Issues>,
    ) -> Self {
        let fields = request
            .fields
            .iter()
            .map(|row| output_field(row, window, cx))
            .collect();
        Self::Output(
            request.clone(),
            Field::new(
                tt("issues.binding.comment"),
                &request.comment,
                true,
                window,
                cx,
            ),
            fields,
            Preview::new(Mode::Fields, project, cx),
        )
    }
    fn connection(&self) -> Option<&TrackerConnectionRef> {
        match self {
            Self::Input(req, ..) => req.connection.as_ref(),
            Self::Output(req, ..) => req.connection.as_ref(),
        }
    }
    fn ready(&self, cx: &App) -> bool {
        match self {
            Self::Input(_, query, seconds, _) => {
                query.ready(cx)
                    && seconds.ready(cx)
                    && seconds
                        .text(cx)
                        .parse::<i32>()
                        .is_ok_and(|n| INTERVAL.contains(&n))
            }
            Self::Output(_, comment, fields, _) => {
                !comment.input.read(cx).composing()
                    && (!fields.is_empty() || comment.ready(cx))
                    && fields
                        .iter()
                        .all(|(name, value)| name.ready(cx) && !value.input.read(cx).composing())
            }
        }
    }

    fn render(
        &self,
        stage: usize,
        index: usize,
        items: &[TrackerConnection],
        cx: &Context<Issues>,
    ) -> Div {
        let current = self.connection();
        let title = items
            .iter()
            .find(|item| Some(&reference(item)) == current)
            .map(label)
            .unwrap_or_else(|| current.map(|r| r.id.clone()).unwrap_or_default());
        let choices = pane::select_menu("binding-connection", title)
            .disabled(items.is_empty())
            .items(items.iter().map(|item| {
                let selected = reference(item);
                menu_item(label(item))
                    .selected(Some(&selected) == current)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        if let Some(slot) = this
                            .edit_stage(stage)
                            .and_then(|s| s.bindings.get_mut(index))
                        {
                            let (connection, preview) = match slot {
                                Self::Input(req, _, _, preview) => (&mut req.connection, preview),
                                Self::Output(req, _, _, preview) => (&mut req.connection, preview),
                            };
                            if connection.as_ref() != Some(&selected) {
                                *connection = Some(selected.clone());
                                preview.clear(cx);
                            }
                            cx.notify();
                        }
                    }))
            }));
        let header = row().gap(px(6.)).child(choices).child(
            button("remove-binding", tt("common.action.remove")).on_click(cx.listener(
                move |this, _, _, cx| {
                    if let Some(form) = this.edit_stage(stage)
                        && index < form.bindings.len()
                    {
                        form.bindings.remove(index);
                        cx.notify();
                    }
                },
            )),
        );
        let body = column().flex_none().gap(px(6.)).pl(px(8.)).child(header);
        match self {
            Self::Input(_, query, seconds, preview) => preview.render(
                body.child(query.render()).child(seconds.render()),
                current,
                items,
                cx,
            ),
            Self::Output(_, comment, fields, preview) => preview
                .render(body, current, items, cx)
                .children(fields.iter().enumerate().map(|(i, (name, value))| {
                    column()
                        .flex_none()
                        .gap(px(6.))
                        .child(name.render())
                        .when_some(preview.suggestions(cx), |body, values| {
                            body.child(
                                pane::select_menu(
                                    ("suggestions", i),
                                    tt("issues.binding.suggestions"),
                                )
                                .items(values.iter().map(
                                    |value| {
                                        let target = name.input.clone();
                                        let value = value.clone();
                                        menu_item(value.clone())
                                            .selected(name.text(cx) == value)
                                            .on_click(cx.listener(move |_, _, window, cx| {
                                                target.update(cx, |field, cx| {
                                                    field.set_value(value.clone(), window, cx)
                                                });
                                            }))
                                    },
                                )),
                            )
                        })
                        .child(value.render())
                        .child(
                            button(("remove-output-field", i), tt("common.action.remove"))
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    if let Some(Self::Output(_, _, fields, _)) = this
                                        .edit_stage(stage)
                                        .and_then(|s| s.bindings.get_mut(index))
                                        && i < fields.len()
                                    {
                                        fields.remove(i);
                                        cx.notify();
                                    }
                                })),
                        )
                }))
                .child(
                    button("add-output-field", tt("issues.binding.addField")).on_click(
                        cx.listener(move |this, _, window, cx| {
                            if let Some(Self::Output(_, _, fields, _)) = this
                                .edit_stage(stage)
                                .and_then(|s| s.bindings.get_mut(index))
                            {
                                fields.push(output_field(&StageOutputField::default(), window, cx));
                                cx.notify();
                            }
                        }),
                    ),
                )
                .child(comment.render()),
        }
    }
}

impl Stage {
    pub(super) fn new(
        stage: &BoardStage,
        project: &Field,
        window: &mut Window,
        cx: &mut Context<Issues>,
    ) -> Self {
        let mut bindings = Vec::new();
        for input in &stage.inputs {
            bindings.push(Binding::input(input, window, cx));
        }
        for output in &stage.outputs {
            bindings.push(Binding::output(output, project, window, cx));
        }
        Self {
            name: Field::new(tt("issues.card.stage"), &stage.name, false, window, cx),
            bindings,
        }
    }

    pub(super) fn has_output(&self) -> bool {
        self.bindings
            .iter()
            .any(|binding| matches!(binding, Binding::Output(..)))
    }

    pub(super) fn ready(&self, cx: &App) -> bool {
        self.name.ready(cx) && self.bindings.iter().all(|b| b.ready(cx))
    }

    pub(super) fn apply(&self, stage: &mut BoardStage, cx: &App) {
        stage.name = self.name.text(cx).into();
        stage.inputs.clear();
        stage.outputs.clear();
        for binding in &self.bindings {
            match binding {
                Binding::Input(request, query, seconds, _) => stage.inputs.push(StageInput {
                    query: query.text(cx).to_owned(),
                    interval_seconds: seconds.text(cx).parse().unwrap_or(DEFAULT_INTERVAL),
                    ..request.clone()
                }),
                Binding::Output(request, comment, fields, _) => stage.outputs.push(StageOutput {
                    comment: comment.input.read(cx).value().into(),
                    fields: fields
                        .iter()
                        .map(|(name, value)| StageOutputField {
                            name: name.text(cx).into(),
                            value: value.input.read(cx).value().into(),
                        })
                        .collect(),
                    ..request.clone()
                }),
            }
        }
    }

    pub(super) fn render(
        &self,
        stage: usize,
        items: &[TrackerConnection],
        cx: &Context<Issues>,
    ) -> Div {
        column()
            .flex_none()
            .gap(px(6.))
            .child(self.name.render())
            .children(self.bindings.iter().enumerate().map(|(index, binding)| {
                column()
                    .id(gpui::SharedString::from(format!("binding-{stage}-{index}")))
                    .child(binding.render(stage, index, items, cx))
            }))
            .when_some(items.first(), |body, item| {
                body.child(
                    row().gap(px(6.)).children(
                        [
                            (true, tt("issues.binding.addInput")),
                            (false, tt("issues.binding.addOutput")),
                        ]
                        .map(|(input, title)| {
                            let connection = Some(reference(item));
                            button(
                                (if input { "add-input" } else { "add-output" }, stage),
                                title,
                            )
                            .on_click(cx.listener(
                                move |this, _, window, cx| {
                                    let Some(Editor::Settings(settings)) = &mut this.editor else {
                                        return;
                                    };
                                    let Some(form) = settings.stages.get_mut(stage) else {
                                        return;
                                    };
                                    let connection = connection.clone();
                                    form.bindings.push(if input {
                                        Binding::input(
                                            &StageInput {
                                                connection,
                                                ..Default::default()
                                            },
                                            window,
                                            cx,
                                        )
                                    } else {
                                        Binding::output(
                                            &StageOutput {
                                                connection,
                                                fields: vec![StageOutputField::default()],
                                                ..Default::default()
                                            },
                                            &settings.project,
                                            window,
                                            cx,
                                        )
                                    });
                                    cx.notify();
                                },
                            ))
                        }),
                    ),
                )
            })
    }
}

impl Issues {
    fn edit_stage(&mut self, index: usize) -> Option<&mut Stage> {
        let Editor::Settings(form) = self.editor.as_mut()? else {
            return None;
        };
        form.stages.get_mut(index)
    }

    pub(in crate::panes::issues::editor) fn load_connections(
        &mut self,
        scope: BoardScope,
        cx: &mut Context<Self>,
    ) {
        let service = self.ctx.service.clone();
        self.connections
            .load(cx, |this| &mut this.connections, async move {
                let mut choices = service
                    .list_tracker_connections(Default::default())
                    .await?
                    .connections;
                if scope == BoardScope::Personal {
                    choices.extend(
                        service
                            .list_local_tracker_connections(Default::default())
                            .await?
                            .connections,
                    );
                }
                choices.retain(|item| allowed(scope, item.scope()));
                Ok(choices)
            });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn device_connections_are_only_valid_on_personal_boards() {
        assert!(allowed(
            BoardScope::Personal,
            TrackerConnectionScope::Device
        ));
        assert!(!allowed(BoardScope::Shared, TrackerConnectionScope::Device));
        assert!(allowed(BoardScope::Shared, TrackerConnectionScope::Admin));
        assert!(!allowed(
            BoardScope::Personal,
            TrackerConnectionScope::Unspecified
        ));
    }
}
