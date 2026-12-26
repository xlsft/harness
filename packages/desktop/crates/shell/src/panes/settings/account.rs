mod avatar;
mod devices;
mod language;
mod mfa;
mod password;
mod profile;

use super::{PaneContext, Resource};
use gpui::{AnyView, App, Context, Entity, Subscription, Window, prelude::*, px};
use harness_input::{Changed, Placeholder, Submit, TextInput};
use harness_locales::tt;
use harness_ui::{Theme, button, pane};
use harness_wire::harness::auth::v1::{ListDevicesResponse, User};

struct Account {
    ctx: PaneContext,
    profile: Resource<User>,
    picture: Option<std::sync::Arc<gpui::Image>>,
    password: password::Password,
    mfa: mfa::Mfa,
    editor: Entity<TextInput>,
    editing: bool,
    _submit: Subscription,
    _changed: Subscription,
    language_save: Resource<()>,
    devices: Resource<ListDevicesResponse>,
    revoke: Resource<()>,
    confirming: Option<String>,
}

pub(super) fn open(ctx: PaneContext, window: &mut Window, cx: &mut App) -> AnyView {
    cx.new(|cx| {
        let editor = cx.new(|cx| {
            TextInput::single_line(
                Placeholder::Localized(|| tt("account.profile.displayName")),
                window,
                cx,
            )
        });
        let mut account = Account {
            ctx,
            profile: Resource::default(),
            picture: None,
            mfa: mfa::Mfa::default(),
            password: password::Password::new(window, cx),
            _submit: cx.subscribe(&editor, |this: &mut Account, _, _: &Submit, cx| {
                this.save_name(cx)
            }),
            _changed: cx.subscribe(&editor, |_, _, _: &Changed, cx| cx.notify()),
            editor,
            editing: false,
            language_save: Resource::default(),
            devices: Resource::default(),
            revoke: Resource::default(),
            confirming: None,
        };
        account.load_profile(cx);
        account.load_devices(cx);
        account.load_mfa(cx);
        account
    })
    .into()
}

impl Render for Account {
    fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let theme = Theme::current();

        pane::body("settings-account")
            .gap(px(12.))
            .child(pane::section(tt("settings.account.title")))
            .child(self.profile_view(cx))
            .child(self.language(cx))
            .when(self.profile.data().is_some(), |body| {
                body.child(self.factor_view(cx))
            })
            .when(self.local_password(), |body| {
                body.child(self.password.view(cx))
            })
            .child(self.devices_view(cx))
            .child(pane::setting(
                tt("account.devices.localSignOut"),
                button("local-sign-out", tt("account.signOut"))
                    .color(theme.bad)
                    .on_click(cx.listener(|this, _, _, cx| {
                        let _ = this.ctx.shell.update(cx, |shell, cx| {
                            if shell.can_navigate() {
                                shell.navigate(crate::Command::Logout, cx);
                            }
                        });
                    })),
            ))
    }
}
