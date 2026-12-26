use super::*;

struct Example {
    trigger: FocusHandle,
    field: FocusHandle,
    open: bool,
    top: bool,
}

impl Render for Example {
    fn render(&mut self, _: &mut Window, cx: &mut gpui::Context<Self>) -> impl IntoElement {
        let trigger = div()
            .id("trigger")
            .track_focus(&self.trigger)
            .debug_selector(|| "open".into())
            .child("Open")
            .on_click(cx.listener(|this, _, window, cx| {
                this.trigger.focus(window);
                this.open = true;
                cx.notify();
            }));
        column()
            .w(px(112.))
            .h(px(100.))
            .overflow_hidden()
            .child(trigger)
            .when(self.open, |view| {
                let field = div().track_focus(&self.field).h(px(40.)).child("Field");
                view.child(
                    modal("test-dialog", "Settings", Theme::dark())
                        .when(self.top, |modal| modal.top())
                        .initial_focus(self.field.clone())
                        .child(field)
                        .on_dismiss(cx.listener(|this, _, _, cx| {
                            this.open = false;
                            cx.notify();
                        })),
                )
            })
    }
}

#[gpui::test]
fn dialog_escapes_clipping_traps_focus_and_restores_trigger(cx: &mut gpui::TestAppContext) {
    let (example, cx) = cx.add_window_view(|_, cx| Example {
        trigger: cx.focus_handle().tab_stop(true),
        field: cx.focus_handle().tab_stop(true),
        open: false,
        top: false,
    });
    cx.simulate_resize(gpui::size(px(800.), px(600.)));
    cx.run_until_parked();
    let trigger = cx.debug_bounds("open").unwrap().center();
    cx.simulate_click(trigger, Default::default());
    cx.run_until_parked();
    let dialog = cx.debug_bounds("modal-dialog").unwrap();
    assert_eq!(dialog.center(), point(px(400.), px(300.)));
    cx.update(|window, cx| assert!(example.read(cx).field.is_focused(window)));
    cx.simulate_click(dialog.center(), Default::default());
    for key in ["tab", "tab", "shift-tab", "shift-tab"] {
        cx.simulate_keystrokes(key);
        cx.run_until_parked();
        cx.update(|window, cx| {
            assert!(example.read(cx).open);
            assert!(!example.read(cx).trigger.is_focused(window));
        });
    }
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    cx.update(|window, cx| {
        assert!(!example.read(cx).open);
        assert!(example.read(cx).trigger.is_focused(window));
        example.update(cx, |view, _| view.top = true);
    });
    cx.simulate_click(trigger, Default::default());
    cx.run_until_parked();
    assert_eq!(cx.debug_bounds("modal-dialog").unwrap().top(), px(72.));
    cx.simulate_click(point(px(10.), px(450.)), Default::default());
    cx.run_until_parked();
    cx.update(|_, cx| assert!(!example.read(cx).open));
}
