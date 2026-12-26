//! Authorize each navigation separately, including fallback after a browser failure.
use gpui::{AnyWindowHandle, Context, Window};
use harness_actions::Service;
use harness_links::browser_address;
use harness_locales::tt;
use harness_wire::harness::{agent::v1::OpenBrowserRequest, library::v1::OpenArtifactRequest};

use super::{
    super::{Pane, local_info},
    Gallery,
};

pub(super) enum Launch {
    External(String),
    Embedded(AnyWindowHandle, String),
}

async fn address(service: &Service, id: &str) -> Result<String, String> {
    let response = service
        .open_artifact(OpenArtifactRequest { id: id.to_owned() })
        .await?;
    if !browser_address(&response.url) {
        return Err(tt("artifacts.error.open").to_owned());
    }
    Ok(response.url)
}

impl Gallery {
    pub(super) fn open_browser(&mut self, id: &str, cx: &mut Context<Self>) {
        if self.artifact(id).is_none()
            || self
                .selection
                .as_ref()
                .is_some_and(|request| request.version != 0)
        {
            return;
        }
        self.launch(id.to_owned(), None, cx);
    }

    pub(super) fn open_artifact(&mut self, id: String, window: &Window, cx: &mut Context<Self>) {
        let Some(shell) = self.ctx.shell.upgrade() else {
            return;
        };
        let shell = shell.read(cx);
        if shell
            .page
            .as_ref()
            .is_none_or(|page| page.view.entity_id() != cx.entity_id())
        {
            return;
        }
        let embedded = shell.active.as_ref().and_then(|session| {
            let session = session.read().ok()?;
            let id = shell.selected.as_deref()?;
            (session.caught_up() && local_info(&session, id)?.acp.is_none())
                .then(|| (window.window_handle(), id.to_owned()))
        });
        self.launch(id, embedded, cx);
    }

    fn launch(
        &mut self,
        id: String,
        embedded: Option<(AnyWindowHandle, String)>,
        cx: &mut Context<Self>,
    ) {
        if self.busy() || self.editor.is_some() || id.is_empty() {
            return;
        }
        self.clear_feedback();
        let service = self.ctx.service.clone();
        self.browser.load_then(
            cx,
            |this| &mut this.browser,
            async move {
                let url = address(&service, &id).await?;
                let Some((window, session_id)) = embedded else {
                    return Ok(Launch::External(url));
                };
                let request = OpenBrowserRequest {
                    session_id: session_id.clone(),
                    url,
                    ..Default::default()
                };
                if service.open_browser(request).await.is_ok() {
                    return Ok(Launch::Embedded(window, session_id));
                }
                // The browser may already have redeemed the previous one-use URL.
                address(&service, &id).await.map(Launch::External)
            },
            |this, cx| match this.browser.take() {
                Some(Launch::External(url)) => cx.open_url(&url),
                Some(Launch::Embedded(handle, id)) => {
                    let source = cx.entity_id();
                    let _ = handle.update(cx, |_, window, cx| {
                        let _ = this.ctx.shell.update(cx, |shell, cx| {
                            if shell.selected.as_ref() == Some(&id)
                                && shell
                                    .page
                                    .as_ref()
                                    .is_some_and(|page| page.view.entity_id() == source)
                            {
                                shell.open_pane(Pane::Browser, window, cx);
                            }
                        });
                    });
                }
                None => {}
            },
        );
    }
}
