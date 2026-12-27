//! Explicit composer modes. Sending a normal message never interprets its text as a shell command.
use super::Shell;
use gpui::{Context, Div, Focusable, KeyDownEvent, Window, div, prelude::*, px};
use harness_input::{Direction, Key, Placeholder};
use harness_locales::tt;
use harness_session::Session;
use harness_ui::{Theme, button, column, icon_button, row};
use harness_wire::harness::agent::v1::{RunShellCommandRequest, SessionFeature};
use uuid::Uuid;

#[derive(Clone, Copy, Default, Debug, PartialEq, Eq)]
pub(crate) enum Mode {
    #[default]
    Message,
    Shell,
    Memory(Destination),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Destination {
    Project,
    User,
    Rules,
}

impl Destination {
    fn target(self) -> &'static str {
        match self {
            Self::Project => "AGENTS.md",
            Self::User => "user memory",
            Self::Rules => ".harness/rules",
        }
    }

    fn label(self) -> &'static str {
        if self == Self::User {
            tt("composer.memory.user")
        } else {
            self.target()
        }
    }
}

impl Mode {
    pub(crate) fn normal(self) -> bool {
        self == Self::Message
    }
    pub(crate) fn shell(self) -> bool {
        self == Self::Shell
    }
    pub(crate) fn message(self, body: String) -> String {
        match self {
            Self::Memory(destination) => {
                format!("# {} (save to {})", body.trim(), destination.target())
            }
            Self::Message => body,
            Self::Shell => unreachable!("shell submissions use RunShellCommand"),
        }
    }
    pub(crate) fn placeholder(self) -> Placeholder {
        Placeholder::Localized(match self {
            Self::Message => || tt("composer.input.shellPlaceholder"),
            Self::Shell => || tt("composer.shell.placeholder"),
            Self::Memory(_) => || tt("composer.memory.placeholder"),
        })
    }
    pub(crate) fn supported(self, session: &Session) -> bool {
        !self.shell()
            || session.info().is_some_and(|info| {
                !info
                    .unsupported_features()
                    .any(|f| f == SessionFeature::ShellCommands)
            })
    }

    pub(crate) fn color(self) -> Option<gpui::Rgba> {
        let theme = Theme::current();

        match self {
            Self::Shell => Some(theme.orange),
            Self::Memory(_) => Some(theme.pink),
            Self::Message => None,
        }
    }
}

impl Shell {
    pub(crate) fn reset_mode(&mut self, cx: &mut Context<Self>) {
        self.set_mode(Mode::Message, cx);
    }

    fn set_mode(&mut self, mode: Mode, cx: &mut Context<Self>) {
        self.drafts.mode = mode;
        self.editor.update(cx, |field, cx| {
            field.set_placeholder(mode.placeholder(), cx)
        });
        self.refresh_slash(cx);
    }

    pub(crate) fn edit_draft(&mut self, cx: &mut Context<Self>) {
        let input = self.editor.read(cx);
        let mode = match input.value() {
            "$" | "!" => Mode::Shell,
            "#" => Mode::Memory(Destination::Project),
            _ => return self.refresh_slash(cx),
        };
        if self.busy()
            || !self.drafts.mode.normal()
            || input.composing()
            || !self.drafts.attachments.is_empty()
            || self.drafts.attachments.loading()
            || !self
                .active
                .as_ref()
                .and_then(|session| session.read().ok())
                .is_some_and(|session| session.writable() && mode.supported(&session))
        {
            return self.refresh_slash(cx);
        }
        self.set_mode(mode, cx);
        self.editor
            .update(cx, |field, cx| field.replace(0..1, "", cx));
    }

    pub(crate) fn mode_action(
        &mut self,
        action: &Key,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if matches!(action, Key::Delete(Direction::Left)) && self.editor.read(cx).value().is_empty()
        {
            self.exit_mode(window, cx);
        }
    }
    pub(crate) fn mode_key(
        &mut self,
        event: &KeyDownEvent,
        window: &mut Window,
        cx: &mut Context<Self>,
    ) {
        if event.keystroke.key == "escape" {
            self.exit_mode(window, cx);
        }
    }
    fn exit_mode(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let input = self.editor.read(cx);
        if self.drafts.mode.normal()
            || self.busy()
            || input.composing()
            || !input.focus_handle(cx).is_focused(window)
        {
            return;
        }
        self.drafts.shell.clear();
        self.set_mode(Mode::Message, cx);
        cx.stop_propagation();
    }

    pub(crate) fn mode_badge(&self, cx: &Context<Self>) -> Option<harness_ui::IconButton> {
        let mode = self.drafts.mode;
        let color = mode.color()?;
        let glyph = if mode.shell() { "term" } else { "page" };
        Some(
            icon_button("exit-composer-mode", glyph, tt("composer.mode.exit"))
                .color(color)
                .disabled(self.busy())
                .on_click(cx.listener(|this, _, window, cx| {
                    this.drafts.shell.clear();
                    this.set_mode(Mode::Message, cx);
                    this.editor.read(cx).focus_handle(cx).focus(window);
                })),
        )
    }

    pub(crate) fn mode_options(&self, cx: &Context<Self>) -> Option<Div> {
        let theme = Theme::current();

        match self.drafts.mode {
            Mode::Message => None,
            Mode::Shell => Some(
                column()
                    .children(
                        self.drafts
                            .shell
                            .error()
                            .map(|error| div().text_color(theme.bad).child(error.to_owned())),
                    )
                    .child(
                        div()
                            .text_size(px(11.))
                            .text_color(theme.orange)
                            .child(tt("composer.shell.hint")),
                    ),
            ),
            Mode::Memory(selected) => Some(
                row()
                    .gap_1()
                    .text_size(px(11.))
                    .text_color(theme.muted)
                    .child(tt("composer.memory.saveTo"))
                    .children(
                        [Destination::Project, Destination::User, Destination::Rules]
                            .into_iter()
                            .enumerate()
                            .map(|(index, target)| {
                                button(("memory-target", index), target.label())
                                    .selected(selected == target)
                                    .disabled(self.busy())
                                    .on_click(cx.listener(move |this, _, window, cx| {
                                        this.set_mode(Mode::Memory(target), cx);
                                        this.editor.read(cx).focus_handle(cx).focus(window);
                                    }))
                            }),
                    ),
            ),
        }
    }

    pub(super) fn run_draft(&mut self, session_id: String, text: String, cx: &mut Context<Self>) {
        let request = RunShellCommandRequest {
            session_id: session_id.clone(),
            command: text.trim().to_owned(),
            uuid: Uuid::new_v4().to_string(),
        };
        let service = self.service();
        self.drafts.shell.load_then(
            cx,
            |this| &mut this.drafts.shell,
            async move { service.run_shell_command(request).await },
            move |this, cx| {
                if this.selected.as_ref() == Some(&session_id)
                    && this.drafts.mode.shell()
                    && this.editor.read(cx).value() == text
                {
                    this.set_mode(Mode::Message, cx);
                    this.editor
                        .update(cx, |field, cx| field.replace(0..text.len(), "", cx));
                }
            },
        );
    }
}

impl Shell {
    pub(crate) fn stop_user_shell(
        &mut self,
        _: gpui::Entity<harness_transcript::Transcript>,
        request: &harness_wire::harness::agent::v1::StopShellCommandRequest,
        cx: &mut Context<Self>,
    ) {
        if self.drafts.stop.loading()
            || self.selected.as_ref() != Some(&request.session_id)
            || !self
                .active
                .as_ref()
                .and_then(|state| state.read().ok())
                .is_some_and(|session| session.id() == request.session_id && session.writable())
        {
            return;
        }
        let service = self.service();
        let request = request.clone();
        self.drafts
            .stop
            .load(cx, |this| &mut this.drafts.stop, async move {
                service.stop_shell_command(request).await
            });
    }

    pub(crate) fn stop_feedback(&self) -> Option<Div> {
        let theme = Theme::current();

        self.drafts
            .stop
            .error()
            .map(|error| div().text_color(theme.bad).child(error.to_owned()))
    }
}
