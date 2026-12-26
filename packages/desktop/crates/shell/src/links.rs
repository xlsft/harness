use gpui::{Context, Div, Window, div, prelude::*, px};
use harness_links::DeepLink;
use harness_locales::tt;
use harness_ui::{Theme, button, panel};

use super::{Command, Screen, Shell};

// An unavailable session must never redirect its prompt into the currently selected chat.
fn destination(link: DeepLink, known: impl FnOnce(&str) -> bool) -> DeepLink {
    match link {
        DeepLink::Session { id, prompt } if !prompt.is_empty() && !known(&id) => DeepLink::New {
            prompt,
            folder: String::new(),
            folder_dropped: false,
        },
        link => link,
    }
}

impl Shell {
    /// Accept the next validated link only when no preceding navigation or submit is in flight.
    pub fn can_navigate(&self) -> bool {
        matches!(self.screen, Screen::Sessions) && !self.busy() && self.pending_link.is_none()
    }

    /// Open an existing session or stage an unsent draft for explicit creation by the user.
    pub fn open_link(&mut self, link: DeepLink, window: &mut Window, cx: &mut Context<Self>) {
        if !self.can_navigate() {
            return;
        }
        let mut link = destination(link, |id| self.sessions.get(id).is_some());
        // The OS validated the path on this computer, never on the active tunnel.
        if self.active_host.is_some()
            && let DeepLink::New {
                folder,
                folder_dropped,
                ..
            } = &mut link
            && !folder.is_empty()
        {
            folder.clear();
            *folder_dropped = true;
        }
        match &link {
            DeepLink::Session { id, prompt } => {
                if self.selected.as_ref() == Some(id) {
                    self.show_sidebar = false;
                    self.insert_prompt(prompt, window, cx);
                } else if self.navigate(Command::Open(id.clone()), cx) {
                    self.pending_link = Some(link);
                }
            }
            DeepLink::New {
                prompt,
                folder,
                folder_dropped,
            } => {
                if !self.new_session(window, cx) {
                    return;
                }
                self.choose_folder(folder.clone(), cx);
                self.insert_prompt(prompt, window, cx);
                if self.linked_draft || *folder_dropped || !folder.is_empty() {
                    self.pending_link = Some(link);
                }
            }
            DeepLink::Settings { section } => {
                self.open_settings(Some(section.clone()), window, cx);
            }
        }
        cx.notify();
    }

    fn insert_prompt(&mut self, prompt: &str, window: &mut Window, cx: &mut Context<Self>) {
        if prompt.is_empty() {
            return;
        }
        if let Some(id) = &self.selected {
            self.linked.insert(id.clone());
        } else {
            self.linked_draft = true;
        }
        self.append_draft(prompt, window, cx);
    }

    pub(super) fn apply_link(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        // New-session prompts are already in the draft, including edits made before submit.
        if let Some(DeepLink::Session { id, prompt }) = self.pending_link.take()
            && self.selected.as_ref() == Some(&id)
        {
            self.insert_prompt(&prompt, window, cx);
        }
    }

    pub(super) fn link_notice(&self, cx: &mut Context<Self>) -> Option<Div> {
        let theme = Theme::current();

        let linked = self
            .selected
            .as_ref()
            .map_or(self.linked_draft, |id| self.linked.contains(id));
        let warning = linked.then(|| {
            div()
                .text_color(theme.warn)
                .child(tt("session.link.draftNotice"))
        });
        if self.selected.is_some() {
            return warning;
        }
        let (folder, dropped) = match &self.pending_link {
            Some(DeepLink::New {
                folder,
                folder_dropped,
                ..
            }) => (folder.as_str(), *folder_dropped),
            _ if self.linked_draft => ("", false),
            _ => return None,
        };
        Some(
            panel()
                .p_3()
                .gap_2()
                .w_full()
                .max_w(px(450.))
                .when(dropped, |view| {
                    view.child(
                        div()
                            .text_color(theme.warn)
                            .child(tt("session.link.folderUnavailable")),
                    )
                })
                .children(warning)
                .when(!folder.is_empty() && folder == self.folder.path(), |view| {
                    view.child(div().truncate().child(folder.to_owned()))
                })
                .child(
                    button("dismiss-link", tt("common.action.dismiss")).on_click(cx.listener(
                        |this, _, _, cx| {
                            this.pending_link = None;
                            this.linked_draft = false;
                            cx.notify();
                        },
                    )),
                ),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::{DeepLink, Screen, Shell, destination};
    use gpui::TestAppContext;
    use harness_workspace::Registry;
    use std::sync::Arc;

    #[gpui::test]
    fn opening_a_link_preserves_the_draft_without_submitting(cx: &mut TestAppContext) {
        cx.update(harness_input::init);
        let (commands, requests) = async_channel::bounded(1);
        let (_events, updates) = async_channel::bounded(1);
        let (shell, cx) = cx.add_window_view(|window, cx| {
            Shell::new(
                commands,
                updates,
                Arc::new(Registry::default()),
                window,
                cx,
                |_, _| panic!("opening a link cannot reveal a file"),
            )
        });
        shell.update_in(cx, |shell, window, cx| {
            shell.screen = Screen::Sessions;
            shell
                .editor
                .update(cx, |editor, cx| editor.set_value("local", window, cx));
            shell.open_link(
                DeepLink::Session {
                    id: "missing".into(),
                    prompt: "review".into(),
                },
                window,
                cx,
            );
            assert!(shell.selected.is_none());
            assert_eq!(shell.editor.read(cx).value(), "local\n\nreview");
            assert!(shell.linked_draft);
            assert!(!shell.drafts.sending());
        });
        cx.run_until_parked();
        assert!(requests.is_empty());
    }

    #[test]
    fn a_missing_session_keeps_the_prompt_in_a_new_unsent_draft() {
        let link = DeepLink::Session {
            id: "missing".into(),
            prompt: "review".into(),
        };
        assert_eq!(destination(link.clone(), |_| true), link);
        assert_eq!(
            destination(link, |_| false),
            DeepLink::New {
                prompt: "review".into(),
                folder: String::new(),
                folder_dropped: false,
            }
        );
    }

    #[test]
    fn links_without_prompts_keep_the_requested_destination() {
        for link in [
            DeepLink::Session {
                id: "unknown".into(),
                prompt: String::new(),
            },
            DeepLink::Settings {
                section: "about".into(),
            },
        ] {
            assert_eq!(destination(link.clone(), |_| false), link);
        }
    }
}
