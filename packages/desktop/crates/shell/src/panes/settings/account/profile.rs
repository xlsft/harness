use super::Account;
use gpui::{Context, Div, Focusable, Window, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Theme, button, column, icon_button, pane, row};
use harness_wire::harness::auth::v1::{
    GetMeRequest, UpdateMeRequest, User, UserSource, user::Role,
};

fn can_rename(user: &User) -> bool {
    !matches!(user.source(), UserSource::Ldap | UserSource::Sso)
}

fn role(user: &User) -> &str {
    match user.role() {
        Role::Admin => tt("account.role.admin"),
        Role::Billing => tt("account.role.billing"),
        Role::Auditor => tt("account.role.auditor"),
        Role::Unspecified if !user.role_name.is_empty() => &user.role_name,
        _ => tt("account.role.member"),
    }
}

fn name_patch(user: &User, name: &str) -> Option<UpdateMeRequest> {
    let name = name.trim();
    if !can_rename(user) || name.is_empty() || name == user.name || name.chars().count() > 80 {
        return None;
    }
    Some(UpdateMeRequest {
        name: Some(name.into()),
        ..Default::default()
    })
}

impl Account {
    pub(super) fn load_profile(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.profile.load_then(
            cx,
            |this| &mut this.profile,
            async move {
                service
                    .get_me(GetMeRequest {})
                    .await?
                    .user
                    .ok_or_else(|| tt("account.profile.missing").into())
            },
            |this, _| this.refresh_picture(),
        );
    }

    fn edit_name(&mut self, window: &mut Window, cx: &mut Context<Self>) {
        let Some(user) = self.profile.data().filter(|user| can_rename(user)) else {
            return;
        };
        self.editing = true;
        self.editor.update(cx, |input, cx| {
            input.set_value(user.name.clone(), window, cx);
            input.focus_handle(cx).focus(window);
        });
        cx.notify();
    }

    pub(super) fn save_name(&mut self, cx: &mut Context<Self>) {
        if !self.editing || self.profile.loading() {
            return;
        }
        let Some(user) = self.profile.data() else {
            return;
        };
        let name = self.editor.read(cx).value().trim();
        if name.chars().count() > 80 {
            return;
        }
        let Some(patch) = name_patch(user, name) else {
            self.editing = false;
            cx.notify();
            return;
        };
        let service = self.ctx.service.clone();
        let submitted = name.to_owned();
        self.profile.refresh_then(
            cx,
            |this| &mut this.profile,
            async move {
                service
                    .update_me(patch)
                    .await?
                    .user
                    .ok_or_else(|| tt("account.profile.missing").into())
            },
            move |this, cx| {
                this.refresh_picture();
                if this.editor.read(cx).value().trim() == submitted {
                    this.editing = false;
                }
            },
        );
    }

    pub(super) fn profile_view(&self, cx: &mut Context<Self>) -> Div {
        let theme = Theme::current();

        let Some(user) = self.profile.data() else {
            if let Some(error) = self.profile.error() {
                return pane::retry(
                    error.to_owned(),
                    cx.listener(|this, _, _, cx| this.load_profile(cx)),
                );
            }
            return pane::loading();
        };
        let name = [&user.name, &user.username, &user.email]
            .into_iter()
            .find(|s| !s.is_empty())
            .cloned()
            .unwrap_or_default();
        let detail = if user.username.is_empty() {
            user.email.clone()
        } else {
            format!("@{} · {}", user.username, user.email)
        };
        let busy = self.profile.loading();
        let title = if self.editing {
            let too_long = self.editor.read(cx).value().trim().chars().count() > 80;
            column()
                .gap_1()
                .child(
                    row()
                        .gap_2()
                        .child(div().flex_1().min_w_0().child(self.editor.clone()))
                        .child(
                            button("save-name", tt("common.action.save"))
                                .primary()
                                .disabled(busy || too_long)
                                .on_click(cx.listener(|this, _, _, cx| this.save_name(cx))),
                        )
                        .child(
                            button("cancel-name", tt("common.action.cancel"))
                                .disabled(busy)
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.editing = false;
                                    cx.notify();
                                })),
                        ),
                )
                .when(too_long, |body| {
                    body.child(pane::error(tt("account.profile.tooLong")))
                })
        } else {
            row()
                .gap_2()
                .child(pane::caption(name, detail))
                .when(can_rename(user), |body| {
                    body.child(
                        icon_button("rename-user", "edit", tt("account.profile.editName"))
                            .disabled(busy)
                            .on_click(
                                cx.listener(|this, _, window, cx| this.edit_name(window, cx)),
                            ),
                    )
                })
        };
        let method = match user.source() {
            UserSource::Ldap => "LDAP",
            UserSource::Sso | UserSource::Scim => "SSO",
            _ => tt("account.password.title"),
        };
        column()
            .gap(px(6.))
            .child(title)
            .child(self.picture_actions(!user.image.is_empty() || user.image_object.is_some(), cx))
            .when_some(self.profile.error(), |body, error| {
                body.child(pane::error(error.to_owned()))
            })
            .child(
                row().flex_wrap().gap_2().children(
                    std::iter::once(role(user))
                        .chain(user.groups.iter().map(String::as_str))
                        .map(|label| {
                            div()
                                .border_1()
                                .border_color(theme.line)
                                .px_1()
                                .text_color(theme.muted)
                                .child(label.to_owned())
                        }),
                ),
            )
            .child(pane::setting(
                tt("account.profile.signIn"),
                div().child(method),
            ))
            .child(pane::setting(
                tt("account.profile.joined"),
                div().child(super::super::activity::date(&user.created_at)),
            ))
            .child(pane::setting(
                tt("account.profile.lastSignIn"),
                div().child(super::super::activity::activity(
                    &user.last_sign_in_at,
                    false,
                )),
            ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn rename_respects_the_identity_provider_and_leaves_picture_unset() {
        let mut user = User {
            name: "first".into(),
            ..Default::default()
        };
        assert_eq!(
            name_patch(&user, " next "),
            Some(UpdateMeRequest {
                name: Some("next".into()),
                image: None
            })
        );
        assert!(name_patch(&user, " first ").is_none());
        assert!(name_patch(&user, &"字".repeat(81)).is_none());
        for source in [UserSource::Ldap, UserSource::Sso] {
            user.source = source.into();
            assert!(name_patch(&user, "next").is_none());
        }
    }
}
