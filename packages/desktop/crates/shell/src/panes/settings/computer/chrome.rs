use super::Computer;
use gpui::{Context, Div, prelude::*, px};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, pane};
use harness_wire::harness::agent::v1::{GetRealChromeRequest, RevokeBrowserSiteRequest};

impl Computer {
    pub(super) fn load_chrome(&mut self, site: Option<String>, cx: &mut Context<Self>) {
        if self.chrome.loading() {
            return;
        }
        let service = self.ctx.service.clone();
        let current = self.chrome.data().cloned();
        self.chrome
            .refresh(cx, |this| &mut this.chrome, async move {
                if let (Some(site), Some(mut current)) = (site, current) {
                    current.allowed_sites = service
                        .revoke_browser_site(RevokeBrowserSiteRequest { site })
                        .await?
                        .allowed_sites;
                    return Ok(current);
                }
                service
                    .get_real_chrome(GetRealChromeRequest::default())
                    .await
            });
    }

    pub(super) fn chrome_options(&self, theme: Theme, cx: &Context<Self>) -> Div {
        let mut body = column()
            .gap(px(8.))
            .flex_none()
            .child(pane::section(tt("settings.computer.chrome.title"), theme));
        if let Some(error) = self.chrome.error() {
            body = body.child(pane::retry(
                error.to_owned(),
                theme,
                cx.listener(|this, _, _, cx| this.load_chrome(None, cx)),
            ));
        }
        let Some(state) = self.chrome.data() else {
            return body;
        };
        let availability = if state.available {
            tt("settings.computer.chrome.ready")
        } else {
            tt("settings.computer.chrome.setup")
        };
        body.child(format_tt(
            "settings.computer.chrome.description",
            &[&availability],
        ))
        .when(state.allowed_sites.is_empty(), |body| {
            body.child(tt("settings.computer.chrome.empty"))
        })
        .children(state.allowed_sites.iter().enumerate().map(|(index, site)| {
            let host = site.clone();
            pane::setting(
                site.clone(),
                button(
                    ("revoke", index),
                    tt("settings.computer.chrome.revoke"),
                    theme,
                )
                .color(theme.bad)
                .disabled(self.chrome.loading())
                .on_click(
                    cx.listener(move |this, _, _, cx| this.load_chrome(Some(host.clone()), cx)),
                ),
                theme,
            )
        }))
    }
}
