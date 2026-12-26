//! Browse the active agent's filesystem without resolving its paths on this computer.
use async_channel::Sender;
use gpui::{Context, Focusable, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Modal, RowFocus, Theme, button, folder_action, icon, modal, pane, row};
use harness_wire::harness::agent::v1::{ListDirectoryRequest, ListDirectoryResponse};

use super::{Shell, pick_directory};
use crate::panes::resource::Resource;

pub(super) struct Browser {
    request: ListDirectoryRequest,
    listing: Resource<ListDirectoryResponse>,
    selection: Sender<String>,
}

impl Shell {
    pub(crate) fn pick_directory(
        &mut self,
        cx: &mut Context<Self>,
    ) -> impl Future<Output = Result<Option<String>, String>> + use<> {
        let mut native = None;
        let mut remote = None;
        if self.active_host.is_none() {
            native = Some(pick_directory(cx));
        } else if self.folder.browser.is_none() {
            let (selection, result) = async_channel::bounded(1);
            self.folder.browser = Some(Browser {
                request: ListDirectoryRequest::default(),
                listing: Resource::default(),
                selection,
            });
            self.browse(String::new(), false, cx);
            remote = Some(result);
        }
        async move {
            if let Some(native) = native {
                native.await
            } else if let Some(receiver) = remote {
                Ok(receiver.recv().await.ok())
            } else {
                Err(tt("common.status.busyRetry").into())
            }
        }
    }

    fn browse(&mut self, path: String, include_hidden: bool, cx: &mut Context<Self>) {
        let service = self.service();
        let Some(browser) = self.folder.browser.as_mut() else {
            return;
        };
        let request = ListDirectoryRequest {
            path,
            include_hidden,
        };
        browser.request = request.clone();
        browser.listing.refresh(
            cx,
            |this| &mut this.folder.browser.as_mut().unwrap().listing,
            async move { service.list_directory(request).await },
        );
    }

    fn close_browser(&mut self, select: bool, window: &mut Window, cx: &mut Context<Self>) {
        let Some(browser) = self.folder.browser.take() else {
            return;
        };
        if self.folder.picking() {
            self.editor.read(cx).focus_handle(cx).focus(window);
        }
        if select
            && !browser.listing.loading()
            && browser.listing.error().is_none()
            && let Some(list) = browser.listing.data()
            && !list.path.is_empty()
        {
            let _ = browser.selection.try_send(list.path.clone());
        }
        cx.notify();
    }

    pub(crate) fn directory_dialog(&self, theme: Theme, cx: &mut Context<Self>) -> Option<Modal> {
        let browser = self.folder.browser.as_ref()?;
        let request = &browser.request;
        let hidden = request.include_hidden;
        let listing = &browser.listing;
        let select = listing.data().is_some_and(|list| !list.path.is_empty())
            && !listing.loading()
            && listing.error().is_none();
        let mut dialog = modal("remote-directory", tt("session.folder.pickerTitle"), theme)
            .on_dismiss(cx.listener(|this, _, window, cx| this.close_browser(false, window, cx)))
            .footer(
                row()
                    .gap(px(6.))
                    .child(
                        button("cancel-folder", tt("common.action.cancel"), theme).on_click(
                            cx.listener(|this, _, window, cx| {
                                this.close_browser(false, window, cx)
                            }),
                        ),
                    )
                    .child(
                        div()
                            .debug_selector(|| "remote-select-directory".into())
                            .child(
                                button("select-folder", tt("common.action.select"), theme)
                                    .primary()
                                    .disabled(!select)
                                    .on_click(cx.listener(|this, _, window, cx| {
                                        this.close_browser(true, window, cx)
                                    })),
                            ),
                    ),
            );
        if listing.loading() {
            dialog = dialog.child(pane::loading(theme));
        }
        if let Some(error) = listing.error() {
            let path = request.path.clone();
            dialog = dialog.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(move |this, _, _, cx| this.browse(path.clone(), hidden, cx)),
            ));
        }
        if let Some(list) = listing.data() {
            let path = list.path.clone();
            let parent = list.parent.clone();
            dialog = dialog
                .child(div().text_color(theme.strong).child(path.clone()))
                .child(
                    row()
                        .gap(px(6.))
                        .flex_wrap()
                        .child(
                            button("parent-directory", tt("remote.folder.parent"), theme)
                                .disabled(parent.is_empty())
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    this.browse(parent.clone(), hidden, cx)
                                })),
                        )
                        .child(
                            button("hidden-directories", tt("remote.folder.hidden"), theme)
                                .selected(hidden)
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    this.browse(path.clone(), !hidden, cx)
                                })),
                        ),
                );
            if list.entries.is_empty() {
                dialog = dialog.child(
                    div()
                        .text_color(theme.muted)
                        .child(tt("remote.folder.empty")),
                );
            }
            dialog = dialog.children(list.entries.iter().enumerate().map(|(index, entry)| {
                let path = format!("{}/{}", list.path.trim_end_matches('/'), entry.name);
                folder_action(row().id(("directory", index)), theme, RowFocus::Item)
                    .debug_selector(move || format!("remote-directory-{index}"))
                    .gap(px(8.))
                    .h(px(28.))
                    .flex_none()
                    .child(icon(
                        if entry.git_repository {
                            "branch"
                        } else {
                            "folder"
                        },
                        14.,
                        theme.muted,
                    ))
                    .child(div().truncate().child(entry.name.clone()))
                    .on_click(
                        cx.listener(move |this, _, _, cx| this.browse(path.clone(), hidden, cx)),
                    )
            }));
        }
        Some(dialog)
    }
}
