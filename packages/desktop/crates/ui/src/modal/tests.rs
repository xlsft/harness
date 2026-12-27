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
                    modal("test-dialog", "Settings")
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

#[gpui::test]
fn nested_dialogs_restore_focus_and_accept_menu_clicks_beyond_their_edges(
    cx: &mut gpui::TestAppContext,
) {
    struct Stack {
        depth: usize,
        triggers: [FocusHandle; 3],
        picked: Option<usize>,
    }

    impl Stack {
        fn dialog(&self, level: usize, cx: &gpui::Context<Self>) -> Modal {
            let field = div()
                .id("next")
                .track_focus(&self.triggers[level])
                .debug_selector(|| format!("open-{level}"))
                .h(px(24.))
                .child("Open");
            let dialog = modal(("dialog", level), "Details")
                .initial_focus(self.triggers[level].clone())
                .on_dismiss(cx.listener(move |this, _, _, cx| {
                    this.depth = level;
                    cx.notify();
                }));
            if level + 1 == self.triggers.len() {
                return dialog.child(crate::menu("choice", field).items((0..3).map(|index| {
                    crate::menu_item(format!("Option {index}"))
                        .on_click(cx.listener(move |this, _, _, _| this.picked = Some(index)))
                })));
            }
            let field = field.on_click(cx.listener(move |this, _, _, cx| {
                this.depth = level + 2;
                cx.notify();
            }));
            dialog.child(field).when(self.depth > level + 1, |dialog| {
                dialog.child(self.dialog(level + 1, cx))
            })
        }
    }

    impl Render for Stack {
        fn render(&mut self, _: &mut Window, cx: &mut gpui::Context<Self>) -> impl IntoElement {
            column()
                .size(px(80.))
                .overflow_hidden()
                .when(self.depth > 0, |root| root.child(self.dialog(0, cx)))
        }
    }

    let (stack, cx) = cx.add_window_view(|_, cx| Stack {
        depth: 1,
        triggers: std::array::from_fn(|_| cx.focus_handle().tab_stop(true)),
        picked: None,
    });
    cx.simulate_resize(gpui::size(px(800.), px(600.)));
    cx.run_until_parked();
    for selector in ["open-0", "open-1", "menu-trigger-choice"] {
        let target = cx.debug_bounds(selector).unwrap().center();
        cx.simulate_mouse_move(target, None, Default::default());
        cx.simulate_click(target, Default::default());
        cx.run_until_parked();
    }
    let dialog = cx.debug_bounds("modal-dialog").unwrap();
    let item = cx.debug_bounds("menu-item-2").unwrap();
    assert!(item.top() > dialog.bottom());
    assert!(item.bottom() <= px(600.));
    cx.simulate_mouse_move(item.center(), None, Default::default());
    cx.simulate_click(item.center(), Default::default());
    cx.run_until_parked();
    stack.read_with(cx, |view, _| assert_eq!(view.picked, Some(2)));
    for depth in [2, 1, 0] {
        cx.simulate_keystrokes("escape");
        cx.run_until_parked();
        cx.update(|window, cx| {
            let view = stack.read(cx);
            assert_eq!(view.depth, depth);
            if depth > 0 {
                assert!(view.triggers[depth - 1].is_focused(window));
            }
        });
    }
}
