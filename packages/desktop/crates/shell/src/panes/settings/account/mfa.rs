use super::{Account, Resource};
use gpui::{
    Context, Div, Entity, Image, ImageFormat, Subscription, Window, div, img, prelude::*, px, white,
};
use harness_input::{Changed, Placeholder, Submit, TextInput};
use harness_locales::{format_tt, tt};
use harness_ui::{Theme, button, column, copy_button, pane, row};
use harness_wire::harness::auth::v1::{
    ConfirmMfaEnrollmentRequest, DisableMfaRequest, GetMfaStatusRequest, GetMfaStatusResponse,
    RegenerateRecoveryCodesRequest, StartMfaEnrollmentRequest, StartMfaEnrollmentResponse,
};
use std::sync::Arc;

#[derive(Copy, Clone, PartialEq)]
enum Operation {
    Enroll,
    Disable,
    Regenerate,
}

impl Operation {
    fn permitted(self, status: &GetMfaStatusResponse) -> bool {
        match self {
            Self::Enroll => !status.enabled,
            Self::Disable => status.enabled && !status.required,
            Self::Regenerate => status.enabled,
        }
    }
    fn label(self) -> &'static str {
        match self {
            Self::Enroll => tt("common.action.enable"),
            Self::Disable => tt("common.action.disable"),
            Self::Regenerate => tt("account.mfa.replace"),
        }
    }
}

struct Form {
    operation: Operation,
    input: Entity<TextInput>,
    _listeners: [Subscription; 2],
}

#[derive(Default)]
pub(super) struct Mfa {
    status: Resource<GetMfaStatusResponse>,
    enrollment: Resource<StartMfaEnrollmentResponse>,
    result: Resource<Vec<String>>,
    form: Option<Form>,
}

impl Mfa {
    fn pending(&self) -> bool {
        self.status.loading() || self.enrollment.loading() || self.result.loading()
    }
    fn allowed(&self, operation: Operation) -> bool {
        !self.pending()
            && self.status.error().is_none()
            && self
                .status
                .data()
                .is_some_and(|status| operation.permitted(status))
    }
    fn dismiss(&mut self) {
        self.enrollment.clear();
        self.result.clear();
        self.form = None;
    }
}

impl Account {
    pub(super) fn load_mfa(&mut self, cx: &mut Context<Self>) {
        let service = self.ctx.service.clone();
        self.mfa
            .status
            .load(cx, |this| &mut this.mfa.status, async move {
                service.get_mfa_status(GetMfaStatusRequest {}).await
            });
    }

    fn select_factor(&mut self, operation: Operation, window: &mut Window, cx: &mut Context<Self>) {
        if !self.mfa.allowed(operation) {
            return;
        }
        self.mfa.dismiss();
        let placeholder = match operation {
            Operation::Enroll => Placeholder::from("123456"),
            Operation::Disable => Placeholder::Localized(|| tt("account.mfa.codeOrRecovery")),
            Operation::Regenerate => Placeholder::Localized(|| tt("account.mfa.current")),
        };
        let input = cx.new(|cx| TextInput::single_line(placeholder, window, cx));
        self.mfa.form = Some(Form {
            operation,
            _listeners: [
                cx.subscribe(&input, |_, _, _: &Changed, cx| cx.notify()),
                cx.subscribe(&input, |this, _, _: &Submit, cx| this.verify_factor(cx)),
            ],
            input,
        });
        if operation == Operation::Enroll {
            let service = self.ctx.service.clone();
            self.mfa
                .enrollment
                .load(cx, |this| &mut this.mfa.enrollment, async move {
                    service
                        .start_mfa_enrollment(StartMfaEnrollmentRequest {})
                        .await
                });
        }
        cx.notify();
    }

    fn verify_factor(&mut self, cx: &mut Context<Self>) {
        let Some(form) = &self.mfa.form else { return };
        let operation = form.operation;
        let code = form.input.read(cx).value().trim().to_owned();
        if code.is_empty()
            || !self.mfa.allowed(operation)
            || (operation == Operation::Enroll && self.mfa.enrollment.data().is_none())
        {
            return;
        }
        let service = self.ctx.service.clone();
        self.mfa.result.load_then(
            cx,
            |this| &mut this.mfa.result,
            async move {
                match operation {
                    Operation::Enroll => Ok(service
                        .confirm_mfa_enrollment(ConfirmMfaEnrollmentRequest { code })
                        .await?
                        .recovery_codes),
                    Operation::Regenerate => Ok(service
                        .regenerate_recovery_codes(RegenerateRecoveryCodesRequest { code })
                        .await?
                        .recovery_codes),
                    Operation::Disable => {
                        service.disable_mfa(DisableMfaRequest { code }).await?;
                        Ok(Vec::new())
                    }
                }
            },
            |this, cx| {
                this.mfa.form = None;
                this.mfa.enrollment.clear();
                this.load_mfa(cx);
            },
        );
    }

    pub(super) fn factor_view(&self, theme: Theme, cx: &mut Context<Self>) -> Div {
        let factor = &self.mfa;
        let mut body = column()
            .flex_none()
            .gap(px(8.))
            .child(pane::section(tt("account.mfa.title"), theme))
            .child(div().text_color(theme.muted).child(tt("account.mfa.hint")))
            .when(factor.pending(), |body| body.child(pane::loading(theme)))
            .when_some(factor.status.error(), |body, error| {
                body.child(pane::retry(
                    error.to_owned(),
                    theme,
                    cx.listener(|this, _, _, cx| this.load_mfa(cx)),
                ))
            })
            .when_some(
                factor.enrollment.error().or(factor.result.error()),
                |body, error| body.child(pane::error(error.to_owned(), theme)),
            );
        if let Some(codes) = factor.result.data().filter(|codes| !codes.is_empty()) {
            let copy = codes.join("\n");
            return body
                .child(pane::section(tt("account.mfa.codes"), theme))
                .child(tt("account.mfa.keep"))
                .child(
                    row()
                        .flex_wrap()
                        .gap_3()
                        .children(codes.iter().cloned().map(|code| div().child(code))),
                )
                .child(
                    row()
                        .gap_2()
                        .child(copy_button(
                            "copy-recovery",
                            "copy",
                            tt("common.action.copy"),
                            theme,
                            move || copy.clone(),
                        ))
                        .child(button("done", tt("common.status.done"), theme).on_click(
                            cx.listener(|this, _, _, cx| {
                                this.mfa.dismiss();
                                cx.notify();
                            }),
                        )),
                );
        }
        if let Some(form) = &factor.form {
            if let Some(enrollment) = factor.enrollment.data() {
                let picture = Arc::new(Image::from_bytes(
                    ImageFormat::Svg,
                    enrollment.qr_svg.as_bytes().to_vec(),
                ));
                let secret = enrollment.secret.clone();
                body = body.child(tt("account.mfa.setup")).child(
                    row()
                        .flex_wrap()
                        .gap_2()
                        .child(div().bg(white()).p_2().child(img(picture).size(px(148.))))
                        .child(secret.clone())
                        .child(copy_button(
                            "copy-secret",
                            "copy",
                            tt("common.action.copy"),
                            theme,
                            move || secret.clone(),
                        )),
                );
            }
            let show = form.operation != Operation::Enroll || factor.enrollment.data().is_some();
            return body
                .when(show, |body| body.child(form.input.clone()))
                .child(
                    row()
                        .gap_2()
                        .when(show, |line| {
                            line.child(
                                button("verify-factor", form.operation.label(), theme)
                                    .primary()
                                    .disabled(
                                        factor.pending()
                                            || form.input.read(cx).value().trim().is_empty(),
                                    )
                                    .on_click(cx.listener(|this, _, _, cx| this.verify_factor(cx))),
                            )
                        })
                        .child(
                            button("cancel-factor", tt("common.action.cancel"), theme)
                                .disabled(factor.result.loading())
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.mfa.dismiss();
                                    cx.notify();
                                })),
                        ),
                );
        }
        let Some(status) = factor.status.data() else {
            return body;
        };
        body.child(if status.enabled {
            format_tt("account.mfa.remaining", &[&status.recovery_codes_left])
        } else {
            tt("account.mfa.off").into()
        })
        .when(status.required, |body| {
            body.child(tt("account.mfa.required"))
        })
        .child(
            row().flex_wrap().gap_2().children(
                [Operation::Enroll, Operation::Regenerate, Operation::Disable]
                    .into_iter()
                    .filter(|op| op.permitted(status))
                    .map(|operation| {
                        button(
                            ("mfa", operation as usize),
                            if operation == Operation::Regenerate {
                                tt("account.mfa.new")
                            } else {
                                operation.label()
                            },
                            theme,
                        )
                        .disabled(!factor.allowed(operation))
                        .on_click(cx.listener(
                            move |this, _, window, cx| this.select_factor(operation, window, cx),
                        ))
                    }),
            ),
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn enforced_two_factor_still_permits_replacing_recovery_codes() {
        let mut status = GetMfaStatusResponse {
            required: true,
            ..Default::default()
        };
        assert!(Operation::Enroll.permitted(&status));
        assert!(!Operation::Regenerate.permitted(&status));
        status.enabled = true;
        assert!(!Operation::Enroll.permitted(&status));
        assert!(!Operation::Disable.permitted(&status));
        assert!(Operation::Regenerate.permitted(&status));
        status.required = false;
        assert!(Operation::Disable.permitted(&status));
    }
}
