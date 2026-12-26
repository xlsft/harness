use gpui::{App, Context, Entity, Focusable, Subscription, Window, prelude::*};
use harness_input::{Confirmation, TextInput};
use harness_locales::tt;
use harness_wire::harness::agent::v1::{DeleteSshHostRequest, SaveSshHostRequest, SshHost};

use super::{Page, Remote, name};

pub(super) struct Form {
    pub(super) destination: Entity<TextInput>,
    pub(super) name: Entity<TextInput>,
    pub(super) port: Entity<TextInput>,
    pub(super) identity: Entity<TextInput>,
    _watch: Vec<Subscription>,
}

impl Form {
    pub(super) fn new(window: &mut Window, cx: &mut Context<Remote>) -> Self {
        let mut input = |placeholder| cx.new(|cx| TextInput::single_line(placeholder, window, cx));
        let destination = input("user@host");
        let name = input("");
        let port = input("");
        let identity = input("~/.ssh/id_ed25519");
        let watch = [&destination, &name, &port, &identity]
            .into_iter()
            .map(|field| cx.observe(field, |_, _, cx| cx.notify()))
            .collect();
        window.focus(&destination.read(cx).focus_handle(cx));
        Self {
            destination,
            name,
            port,
            identity,
            _watch: watch,
        }
    }

    pub(super) fn ready(&self, cx: &App) -> bool {
        !self.destination.read(cx).value().trim().is_empty()
            && [&self.destination, &self.name, &self.port, &self.identity]
                .into_iter()
                .all(|field| !field.read(cx).composing())
    }

    fn request(&self, cx: &App) -> Result<SaveSshHostRequest, &'static str> {
        let port = port(self.port.read(cx).value()).ok_or_else(|| tt("remote.form.invalidPort"))?;
        Ok(SaveSshHostRequest {
            host: Some(SshHost {
                id: String::new(),
                destination: self.destination.read(cx).value().trim().to_owned(),
                name: self.name.read(cx).value().trim().to_owned(),
                port,
                identity_file: self.identity.read(cx).value().trim().to_owned(),
            }),
        })
    }
}

fn port(value: &str) -> Option<i32> {
    let value = value.trim();
    if value.is_empty() {
        return Some(0);
    }
    value
        .parse::<u16>()
        .ok()
        .filter(|port| *port > 0)
        .map(i32::from)
}

impl Remote {
    pub(super) fn review_removal(&mut self, id: &str, window: &mut Window, cx: &mut Context<Self>) {
        let Some(host) = self.host(id) else { return };
        if self.ctx.active_host(cx).as_deref() != Some(id) {
            self.page = Page::Remove(id.into(), Confirmation::new(name(host).into(), window, cx));
            cx.notify();
        }
    }

    pub(super) fn submit(&mut self, cx: &mut Context<Self>) {
        if self.write.loading() {
            return;
        }
        self.error = None;
        let service = self.ctx.service.clone();
        match &self.page {
            Page::Add(form) if form.ready(cx) => {
                let request = match form.request(cx) {
                    Ok(request) => request,
                    Err(error) => {
                        self.error = Some(error.to_owned());
                        cx.notify();
                        return;
                    }
                };
                self.write.load_then(
                    cx,
                    |this| &mut this.write,
                    async move { service.save_ssh_host(request).await.map(|_| ()) },
                    Self::saved,
                );
            }
            Page::Remove(id, confirmation)
                if confirmation.valid(cx)
                    && self.ctx.active_host(cx).as_ref() != Some(id)
                    && self
                        .host(id)
                        .is_some_and(|host| name(host) == confirmation.target()) =>
            {
                let request = DeleteSshHostRequest { id: id.clone() };
                self.write.load_then(
                    cx,
                    |this| &mut this.write,
                    async move { service.delete_ssh_host(request).await.map(|_| ()) },
                    Self::saved,
                );
            }
            _ => {}
        }
    }

    fn saved(&mut self, cx: &mut Context<Self>) {
        self.back(cx);
        self.refresh(cx);
    }
}

#[test]
fn default_port_is_distinct_from_an_invalid_explicit_port() {
    assert_eq!(port(" "), Some(0));
    assert_eq!(port(" 65535 "), Some(65535));
    for invalid in ["0", "-1", "65536", "host"] {
        assert_eq!(port(invalid), None);
    }
}
