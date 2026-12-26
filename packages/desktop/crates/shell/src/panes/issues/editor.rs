mod board;
use super::{Issues, Resource, actions::Effect, filters::split_labels};
use gpui::{App, Context, Div, Entity, Focusable, Subscription, Window, prelude::*};
use harness_input::{Confirmation, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, button, pane};
use harness_wire::harness::library::v1::{
    BoardScope, Card, CardRelationKind, CommentCardRequest, CreateBoardRequest, CreateCardRequest,
    DeleteBoardRequest, DeleteCardRequest, RelateCardRequest, TrackerConnection, UpdateCardRequest,
};

pub(super) enum Edit {
    Board(BoardScope),
    Settings,
    DeleteBoard,
    New(String),
    Card,
    Comment,
    Relation(CardRelationKind),
    Delete,
}

pub(super) enum Editor {
    Board(CreateBoardRequest, Field),
    Settings(Box<board::Settings>),
    DeleteBoard(DeleteBoardRequest, Confirmation),
    New(CreateCardRequest, CardFields),
    Card(UpdateCardRequest, CardFields),
    Comment(CommentCardRequest, Field),
    Relation(RelateCardRequest, Field),
    Delete(DeleteCardRequest, Confirmation),
}

pub(super) struct Field {
    label: &'static str,
    input: Entity<TextInput>,
    _watch: Subscription,
}

impl Field {
    fn new(
        label: &'static str,
        value: &str,
        multiline: bool,
        window: &mut Window,
        cx: &mut Context<Issues>,
    ) -> Self {
        let input = cx.new(|cx| {
            let mut field = if multiline {
                TextInput::new("", window, cx)
            } else {
                TextInput::single_line("", window, cx)
            };
            field.set_value(value, window, cx);
            field
        });
        Self {
            label,
            _watch: cx.observe(&input, |_, _, cx| cx.notify()),
            input,
        }
    }
    fn render(&self, theme: Theme) -> Div {
        pane::field(self.label, self.input.clone(), theme)
    }
    fn text<'a>(&'a self, cx: &'a App) -> &'a str {
        self.input.read(cx).value().trim()
    }
    fn ready(&self, cx: &App) -> bool {
        !self.input.read(cx).composing() && !self.text(cx).is_empty()
    }
}

pub(super) struct CardFields {
    title: Field,
    description: Field,
    due: Field,
    labels: Field,
}

impl CardFields {
    fn new(card: &Card, window: &mut Window, cx: &mut Context<Issues>) -> Self {
        Self {
            title: Field::new(tt("issues.card.title"), &card.title, false, window, cx),
            description: Field::new(
                tt("issues.card.description"),
                &card.description,
                true,
                window,
                cx,
            ),
            due: Field::new(
                tt("issues.card.due"),
                card.due_at.get(..10).unwrap_or(&card.due_at),
                false,
                window,
                cx,
            ),
            labels: Field::new(
                tt("issues.card.labels"),
                &card.labels.join(", "),
                false,
                window,
                cx,
            ),
        }
    }
}

pub(super) fn due_time(text: &str) -> Option<String> {
    if text.is_empty() {
        return Some(String::new());
    }
    let day = chrono::NaiveDate::parse_from_str(text, "%Y-%m-%d").ok()?;
    Some(format!("{day}T00:00:00.000Z"))
}

pub(super) fn changes(
    card: &Card,
    title: &str,
    description: &str,
    due: &str,
    labels: Vec<String>,
) -> UpdateCardRequest {
    let set_labels = labels != card.labels;
    UpdateCardRequest {
        id: card.id.clone(),
        title: (title != card.title).then(|| title.to_owned()),
        description: (description != card.description).then(|| description.to_owned()),
        due_at: if due == card.due_at.get(..10).unwrap_or(&card.due_at) {
            None
        } else {
            due_time(due)
        },
        set_labels,
        labels: if set_labels { labels } else { Vec::new() },
        ..Default::default()
    }
}

impl Editor {
    fn ready(&self, cx: &App) -> bool {
        match self {
            Self::Board(_, field) | Self::Relation(_, field) | Self::Comment(_, field) => {
                field.ready(cx)
            }
            Self::Card(_, form) | Self::New(_, form) => {
                form.title.ready(cx)
                    && due_time(form.due.text(cx)).is_some()
                    && [&form.description, &form.due, &form.labels]
                        .iter()
                        .all(|f| !f.input.read(cx).composing())
            }
            Self::Settings(form) => form.ready(cx),
            Self::DeleteBoard(_, check) | Self::Delete(_, check) => check.valid(cx),
        }
    }
    pub(super) fn render(
        &self,
        connections: &Resource<Vec<TrackerConnection>>,
        theme: Theme,
        cx: &Context<Issues>,
    ) -> Div {
        let body = pane::body("issue-editor", theme);
        let (title, body) = match self {
            Self::Board(_, field) => (tt("issues.board.create"), body.child(field.render(theme))),
            Self::Relation(req, field) => (
                super::detail::relation_label(req.kind()),
                body.child(field.render(theme)),
            ),
            Self::Comment(_, field) => (tt("issues.card.comment"), body.child(field.render(theme))),
            Self::Card(_, form) | Self::New(_, form) => (
                if matches!(self, Self::New(..)) {
                    tt("issues.card.create")
                } else {
                    tt("common.action.edit")
                },
                body.children(
                    [&form.title, &form.description, &form.due, &form.labels]
                        .map(|field| field.render(theme)),
                ),
            ),
            Self::Settings(form) => (
                tt("issues.board.settings"),
                body.when_some(connections.error(), |body, error| {
                    body.child(pane::error(error.to_owned(), theme))
                })
                .child(form.render(
                    connections.data().map_or(&[], Vec::as_slice),
                    theme,
                    cx,
                )),
            ),
            Self::DeleteBoard(_, check) | Self::Delete(_, check) => {
                (tt("common.action.delete"), body.child(check.field(theme)))
            }
        };
        let caption = if matches!(self, Self::Delete(..) | Self::DeleteBoard(..)) {
            tt("common.action.delete")
        } else {
            tt("common.action.save")
        };
        pane::frame(theme)
            .child(
                pane::header(title, theme)
                    .child(
                        button("cancel-edit", tt("common.action.cancel"), theme).on_click(
                            cx.listener(|this, _, _, cx| {
                                this.editor = None;
                                cx.notify();
                            }),
                        ),
                    )
                    .child(
                        button("apply-edit", caption, theme)
                            .disabled(!self.ready(cx))
                            .on_click(cx.listener(|this, _, _, cx| this.apply_edit(cx))),
                    ),
            )
            .child(body)
    }
}

impl Issues {
    fn selected_card(&self) -> Option<&Card> {
        self.detail.read.data()?.card.as_ref()
    }
    pub(super) fn edit(&mut self, edit: Edit, window: &mut Window, cx: &mut Context<Self>) {
        let editor = match edit {
            Edit::Settings | Edit::DeleteBoard => {
                let Some(data) = self.board.data() else {
                    return;
                };
                let Some(board) = data.board.as_ref().filter(|board| board.can_configure) else {
                    return;
                };
                if matches!(edit, Edit::Settings) {
                    let scope = board.scope();
                    let form = board::Settings::new(board, &data.cards, window, cx);
                    self.load_connections(scope, cx);
                    Editor::Settings(Box::new(form))
                } else {
                    let target = if board.name.is_empty() {
                        board.id.clone()
                    } else {
                        board.name.clone()
                    };
                    Editor::DeleteBoard(
                        DeleteBoardRequest {
                            id: board.id.clone(),
                        },
                        Confirmation::new(target, window, cx),
                    )
                }
            }
            Edit::Board(scope) => Editor::Board(
                CreateBoardRequest {
                    project_id: self.route.project.clone(),
                    scope: scope as i32,
                    ..Default::default()
                },
                Field::new(tt("common.field.name"), "", false, window, cx),
            ),
            Edit::New(stage_id) => Editor::New(
                CreateCardRequest {
                    board_id: self.route.board.clone(),
                    stage_id,
                    ..Default::default()
                },
                CardFields::new(&Card::default(), window, cx),
            ),
            Edit::Card | Edit::Relation(_) | Edit::Comment | Edit::Delete => {
                let Some(card) = self.selected_card() else {
                    return;
                };
                let id = card.id.clone();
                match edit {
                    Edit::Card => Editor::Card(
                        UpdateCardRequest {
                            id,
                            ..Default::default()
                        },
                        CardFields::new(card, window, cx),
                    ),
                    Edit::Relation(kind) => Editor::Relation(
                        RelateCardRequest {
                            id,
                            kind: kind as i32,
                            ..Default::default()
                        },
                        Field::new(tt("issues.relation.other"), "", false, window, cx),
                    ),
                    Edit::Comment => Editor::Comment(
                        CommentCardRequest {
                            id,
                            ..Default::default()
                        },
                        Field::new(tt("issues.card.comment"), "", true, window, cx),
                    ),
                    _ => Editor::Delete(
                        DeleteCardRequest { id },
                        Confirmation::new(card.key.clone(), window, cx),
                    ),
                }
            }
        };
        let first = match &editor {
            Editor::Board(_, field) | Editor::Relation(_, field) | Editor::Comment(_, field) => {
                Some(field)
            }
            Editor::Card(_, form) | Editor::New(_, form) => Some(&form.title),
            Editor::Settings(form) => Some(&form.name),
            Editor::DeleteBoard(..) | Editor::Delete(..) => None,
        };
        if let Some(field) = first {
            window.focus(&field.input.read(cx).focus_handle(cx));
        }
        self.editor = Some(editor);
        cx.notify();
    }

    fn apply_edit(&mut self, cx: &mut Context<Self>) {
        let Some(editor) = self.editor.as_ref().filter(|form| form.ready(cx)) else {
            return;
        };
        let service = self.ctx.service.clone();
        match editor {
            Editor::Settings(form) => {
                let request = form.request(cx);
                self.submit(cx, async move {
                    let id = request.id.clone();
                    service.update_board(request).await?;
                    Ok(Effect::Board(id))
                });
            }
            Editor::DeleteBoard(request, _) => {
                let request = request.clone();
                self.submit(cx, async move {
                    service.delete_board(request).await?;
                    Ok(Effect::Board(String::new()))
                });
            }
            Editor::Board(request, field) => {
                let request = CreateBoardRequest {
                    name: field.text(cx).into(),
                    ..request.clone()
                };
                self.submit(cx, async move {
                    let result = service.create_board(request).await?;
                    Ok(Effect::Board(
                        result.board.map(|board| board.id).unwrap_or_default(),
                    ))
                });
            }
            Editor::New(request, form) => {
                let request = CreateCardRequest {
                    title: form.title.text(cx).into(),
                    description: form.description.input.read(cx).value().into(),
                    labels: split_labels(form.labels.text(cx)),
                    due_at: due_time(form.due.text(cx)).unwrap_or_default(),
                    ..request.clone()
                };
                self.submit(cx, async move {
                    service.create_card(request).await?;
                    Ok(Effect::Refresh)
                });
            }
            Editor::Card(request, form) => {
                let Some(card) = self.selected_card().filter(|card| card.id == request.id) else {
                    return;
                };
                let request = changes(
                    card,
                    form.title.text(cx),
                    form.description.input.read(cx).value(),
                    form.due.text(cx),
                    split_labels(form.labels.text(cx)),
                );
                self.patch(request, cx);
            }
            Editor::Relation(request, field) => {
                self.relate(
                    RelateCardRequest {
                        other: field.text(cx).to_owned(),
                        ..request.clone()
                    },
                    cx,
                );
            }
            Editor::Comment(request, field) => {
                let request = CommentCardRequest {
                    text: field.text(cx).into(),
                    ..request.clone()
                };
                self.submit(cx, async move {
                    service.comment_card(request).await?;
                    Ok(Effect::Refresh)
                });
            }
            Editor::Delete(request, _) => {
                let request = request.clone();
                self.submit(cx, async move {
                    service.delete_card(request).await?;
                    Ok(Effect::Close)
                });
            }
        }
    }
}
