//! Account hook preference and explicit per-content device trust.

mod view;

use std::collections::HashMap;

use gpui::{AnyView, App, AppContext, Context, Window};
use harness_actions::Service;
use harness_wire::harness::agent::v1::{
    ConfiguredHook, ListHooksRequest, ListHooksResponse, SetHooksTrustRequest,
    SetHooksTrustResponse, UpdateUserPreferencesRequest, UserPreferences, configured_hook::Status,
};

use super::{PaneContext, resource::Resource};

pub(super) fn open(ctx: PaneContext, _: &mut Window, cx: &mut App) -> AnyView {
    let request = ListHooksRequest {
        session_id: ctx.session_id,
        cwd: ctx
            .session
            .as_ref()
            .and_then(|session| session.read().ok()?.info().map(|info| info.cwd.clone()))
            .unwrap_or_default(),
    };
    cx.new(|cx| {
        let mut hooks = Hooks::new(ctx.service, request);
        hooks.load(cx);
        hooks
    })
    .into()
}

struct Hooks {
    service: Service,
    request: ListHooksRequest,
    preferences: Resource<UserPreferences>,
    list: Resource<ListHooksResponse>,
    review: Option<String>,
    trust: HashMap<String, Resource<SetHooksTrustResponse>>,
}

impl Hooks {
    fn new(service: Service, request: ListHooksRequest) -> Self {
        Self {
            service,
            request,
            preferences: Resource::default(),
            list: Resource::default(),
            review: None,
            trust: HashMap::new(),
        }
    }

    fn load(&mut self, cx: &mut Context<Self>) {
        if self.preferences.loading() {
            return;
        }
        self.trust.retain(|_, operation| operation.loading());
        let service = self.service.clone();
        self.preferences
            .refresh(cx, |this| &mut this.preferences, async move {
                service.preferences(None).await
            });
        self.refresh(cx);
    }

    fn refresh(&mut self, cx: &mut Context<Self>) {
        self.review = None;
        let service = self.service.clone();
        let request = self.request.clone();
        self.list.refresh(cx, |this| &mut this.list, async move {
            service.list_hooks(request).await
        });
    }

    fn enabled(&self) -> Option<bool> {
        self.preferences
            .data()
            .map(|preferences| preferences.hooks_enabled)
    }

    fn toggle(&mut self, cx: &mut Context<Self>) {
        let Some(enabled) = self.enabled() else {
            return;
        };
        if self.preferences.loading() {
            return;
        }
        let service = self.service.clone();
        let request = toggle_request(enabled);
        self.preferences.refresh_then(
            cx,
            |this| &mut this.preferences,
            async move { service.preferences(Some(request)).await },
            Self::refresh,
        );
    }

    fn ready(&self, hash: &str) -> bool {
        !hash.trim().is_empty()
            && !self.list.loading()
            && self.list.error().is_none()
            && !self.trust.get(hash).is_some_and(Resource::loading)
    }

    fn available(&self, hash: &str) -> bool {
        self.ready(hash) && self.list.data().is_some_and(|list| eligible(list, hash))
    }

    fn review(&mut self, hash: &str, cx: &mut Context<Self>) {
        if self.available(hash) {
            self.review = Some(hash.to_owned());
            cx.notify();
        }
    }

    fn confirm(&mut self, hash: &str, cx: &mut Context<Self>) {
        if !self.available(hash) {
            return;
        }
        let Some(request) = confirmed(&mut self.review, hash) else {
            return;
        };
        let service = self.service.clone();
        let key = hash.to_owned();
        self.trust.entry(key.clone()).or_default().load_then(
            cx,
            move |this| this.trust.entry(key).or_default(),
            async move { service.set_hooks_trust(request).await },
            Self::refresh,
        );
    }
}

fn toggle_request(enabled: bool) -> UpdateUserPreferencesRequest {
    UpdateUserPreferencesRequest {
        hooks_enabled: Some(!enabled),
        ..Default::default()
    }
}

fn eligible(list: &ListHooksResponse, hash: &str) -> bool {
    !hash.trim().is_empty()
        && list
            .hooks
            .iter()
            .any(|hook| hook.status() == Status::NeedsDeviceTrust && hook.trust_hash == hash)
}

fn confirmed(review: &mut Option<String>, hash: &str) -> Option<SetHooksTrustRequest> {
    if review.as_deref() != Some(hash) {
        return None;
    }
    Some(SetHooksTrustRequest {
        hash: review.take()?,
        trusted: true,
    })
}

#[cfg(test)]
mod tests;
