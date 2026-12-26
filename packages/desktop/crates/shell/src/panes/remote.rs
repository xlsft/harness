//! Workspace selection owns host management and key review. Only the runtime can bind a tunnel.
mod cloud;
mod connect;
mod form;
mod view;

use gpui::{AnyView, App, Context, Entity, Subscription, Window, prelude::*};
use harness_input::{Changed, Confirmation, TextInput};
use harness_locales::tt;
use harness_wire::harness::agent::v1::{ListSshHostsRequest, ListSshHostsResponse, SshHost};

use super::{PaneContext, resource::Resource};
use cloud::Cloud;
use connect::Attempt;
use form::Form;

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx: &mut Context<Remote>| {
        let search = cx.new(|cx| TextInput::single_line(tt("remote.search"), window, cx));
        let mut remote = Remote {
            ctx,
            _search: cx.subscribe(&search, |_, _, _: &Changed, cx| cx.notify()),
            search,
            hosts: Resource::default(),
            cloud: Cloud::default(),
            page: Page::Directory,
            write: Resource::default(),
            error: None,
        };
        remote.refresh(cx);
        remote.watch(cx);
        remote
    })
    .into()
}

struct Remote {
    ctx: PaneContext,
    search: Entity<TextInput>,
    _search: Subscription,
    hosts: Resource<ListSshHostsResponse>,
    cloud: Cloud,
    page: Page,
    write: Resource<()>,
    error: Option<String>,
}

enum Page {
    Directory,
    Add(Form),
    Remove(String, Confirmation),
    Connect(Box<Attempt>),
}

impl Remote {
    fn refresh(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.hosts.refresh(cx, |this| &mut this.hosts, async move {
            service.list_ssh_hosts(ListSshHostsRequest {}).await
        });
    }

    fn host(&self, id: &str) -> Option<&SshHost> {
        self.hosts.data()?.hosts.iter().find(|host| host.id == id)
    }

    fn back(&mut self, cx: &mut Context<Self>) {
        if self.write.loading() {
            return;
        }
        self.write.clear();
        self.page = Page::Directory;
        self.error = None;
        cx.notify();
    }

    fn enter(&mut self, host: Option<String>, cx: &mut Context<Self>) {
        let label = match &self.page {
            Page::Connect(attempt) => Some(attempt.title.clone()),
            _ => None,
        };
        let accepted = self.ctx.shell.update(cx, |shell, cx| {
            if !shell.switch_host(host, cx) {
                return false;
            }
            shell.host_label = label;
            true
        });
        self.back(cx);
        if !accepted.unwrap_or(false) {
            self.error = Some(tt("common.status.busyRetry").into());
        }
    }
}

fn name(host: &SshHost) -> &str {
    if host.name.is_empty() {
        &host.destination
    } else {
        &host.name
    }
}
