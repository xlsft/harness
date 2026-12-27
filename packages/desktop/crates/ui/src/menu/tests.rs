use super::*;

struct Filter(FocusHandle);

impl Focusable for Filter {
    fn focus_handle(&self, _: &App) -> FocusHandle {
        self.0.clone()
    }
}

impl Render for Filter {
    fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
        div()
            .track_focus(&self.0)
            .debug_selector(|| "filter".into())
            .size_full()
            .child("Search")
    }
}

struct Example {
    requested: bool,
    input: Entity<Filter>,
    events: Rc<Cell<usize>>,
}

impl Render for Example {
    fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
        let events = self.events.clone();
        let picked = events.clone();
        let action = events.clone();
        let trigger = div().debug_selector(|| "trigger".into()).child("Choose");
        let trailing = div().debug_selector(|| "action".into()).child(
            crate::button("save", "Save")
                .hit_size(22.)
                .on_click(move |_, _, _| action.set(2)),
        );
        column().child(
            menu("menu", trigger)
                .request_open(std::mem::take(&mut self.requested))
                .search(self.input.clone())
                .on_open(move |_, _, _| events.set(1))
                .item(
                    menu_item("First")
                        .section("Group")
                        .trailing(trailing)
                        .on_click(move |_, _, _| picked.set(3)),
                )
                .item(menu_item("Second").on_click({
                    let second = self.events.clone();
                    move |_, _, _| second.set(4)
                })),
        )
    }
}

#[gpui::test]
fn search_and_independent_actions_keep_keyboard_navigation(cx: &mut gpui::TestAppContext) {
    let events = Rc::new(Cell::new(0));
    let (_, cx) = cx.add_window_view(|_, cx| Example {
        requested: false,
        input: cx.new(|cx| Filter(cx.focus_handle())),
        events: events.clone(),
    });
    cx.simulate_resize(gpui::size(px(500.), px(500.)));
    cx.run_until_parked();
    for (selector, expected) in [("trigger", 1), ("filter", 1), ("action", 2)] {
        let point = cx.debug_bounds(selector).unwrap().center();
        cx.simulate_mouse_move(point, None, Default::default());
        cx.simulate_click(point, Default::default());
        cx.run_until_parked();
        assert_eq!(events.get(), expected);
        assert!(cx.debug_bounds("menu-panel").is_some());
    }
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    // GPUI retains the last debug bounds after dismissal. A second activation
    // must fire the opening handler again, not select a command.
    let previous = cx.debug_bounds("menu-item-1").unwrap().center();
    cx.simulate_click(previous, Default::default());
    cx.run_until_parked();
    assert_eq!(events.get(), 2);
    let trigger = cx.debug_bounds("trigger").unwrap().center();
    cx.simulate_mouse_move(trigger, None, Default::default());
    cx.simulate_click(trigger, Default::default());
    cx.run_until_parked();
    assert_eq!(events.get(), 1);
    cx.simulate_keystrokes("down enter");
    cx.run_until_parked();
    assert_eq!(events.get(), 4);
    let previous = cx.debug_bounds("action").unwrap().center();
    cx.simulate_click(previous, Default::default());
    assert_eq!(events.get(), 4);
}
#[test]
fn keyboard_navigation_wraps_and_skips_inactive_items() {
    let action = || menu_item("Command").on_click(|_, _, _| {});
    let items = vec![
        Some(menu_item("Account")),
        Some(action()),
        None,
        Some(action().disabled(true)),
        Some(action()),
    ];
    assert_eq!(navigate(&items, None, "home"), Some(1));
    assert_eq!(navigate(&items, None, "end"), Some(4));
    assert_eq!(navigate(&items, Some(4), "down"), Some(1));
    assert_eq!(navigate(&items, Some(1), "up"), Some(4));
    assert_eq!(navigate(&items, Some(1), "down"), Some(4));
    assert_eq!(navigate(&items, Some(4), "up"), Some(1));
    assert_eq!(navigate(&items, None, "tab"), None);
}

#[gpui::test]
fn requested_menu_focuses_search_and_activates_through_the_same_handler(
    cx: &mut gpui::TestAppContext,
) {
    let events = Rc::new(Cell::new(0));
    let (_, cx) = cx.add_window_view(|_, cx| Example {
        requested: true,
        input: cx.new(|cx| Filter(cx.focus_handle())),
        events: events.clone(),
    });
    cx.simulate_resize(gpui::size(px(500.), px(500.)));
    cx.run_until_parked();
    assert_eq!(events.get(), 1);
    cx.simulate_keystrokes("enter");
    assert_eq!(events.get(), 3);
}

#[test]
fn separated_choices_omit_leading_dividers_and_keep_keyboard_navigation() {
    let choice = || menu_item("Choice").separated().on_click(|_, _, _| {});
    let picker = menu("choices", div()).items([choice(), choice()]);
    assert_eq!(picker.items.len(), 3);
    assert!(picker.items[1].is_none());
    assert_eq!(navigate(&picker.items, Some(0), "down"), Some(2));
}

#[gpui::test]
fn side_menu_aligns_to_its_trigger_and_activates_badged_items(cx: &mut gpui::TestAppContext) {
    struct Navigation(bool);
    impl Render for Navigation {
        fn render(&mut self, _: &mut Window, cx: &mut gpui::Context<Self>) -> impl IntoElement {
            column().items_start().child(
                menu(
                    "nav",
                    div().w(px(120.)).h(px(28.)).debug_selector(|| "nav".into()),
                )
                .anchor(MenuAnchor::RightStart)
                .item(
                    menu_item("Page")
                        .badge("Beta")
                        .current(true)
                        .on_click(cx.listener(|this, _, _, _| this.0 = true)),
                ),
            )
        }
    }
    let (owner, cx) = cx.add_window_view(|_, _| Navigation(false));
    cx.simulate_resize(gpui::size(px(560.), px(400.)));
    cx.run_until_parked();
    let trigger = cx.debug_bounds("nav").unwrap();
    cx.simulate_mouse_move(trigger.center(), None, Default::default());
    cx.simulate_click(trigger.center(), Default::default());
    cx.run_until_parked();
    let panel = cx.debug_bounds("menu-panel").unwrap();
    assert_eq!(panel.top(), trigger.top());
    assert!(panel.left() >= trigger.right());
    let item = cx.debug_bounds("menu-item-0").unwrap();
    let point = point(item.right() - px(18.), item.center().y);
    cx.simulate_mouse_move(point, None, Default::default());
    cx.simulate_click(point, Default::default());
    cx.run_until_parked();
    owner.read_with(cx, |state, _| assert!(state.0));
}

#[gpui::test]
fn closed_context_menu_preserves_navigation_inside_its_trigger(cx: &mut gpui::TestAppContext) {
    struct Target(FocusHandle, Rc<Cell<usize>>);
    impl Render for Target {
        fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
            let keys = self.1.clone();
            let trigger = div()
                .track_focus(&self.0)
                .size_full()
                .on_key_down(move |_, _, _| keys.set(keys.get() + 1));
            // Match the terminal viewport. A tab context trigger instead sizes to its label.
            div().size_full().child(
                menu("context", trigger)
                    .context()
                    .item(menu_item("Command").on_click(|_, _, _| {})),
            )
        }
    }
    let keys = Rc::new(Cell::new(0));
    let (_, cx) = cx.add_window_view(|window, cx| {
        let focus = cx.focus_handle();
        focus.focus(window);
        Target(focus, keys.clone())
    });
    cx.simulate_resize(gpui::size(px(500.), px(500.)));
    cx.run_until_parked();
    cx.simulate_keystrokes("up down home end");
    cx.run_until_parked();
    assert_eq!(keys.get(), 4);
    assert!(cx.debug_bounds("menu-panel").is_none());
    let origin = point(px(110.), px(120.));
    cx.simulate_mouse_move(origin, None, Default::default());
    cx.simulate_mouse_down(origin, gpui::MouseButton::Right, Default::default());
    cx.simulate_mouse_up(origin, gpui::MouseButton::Right, Default::default());
    cx.run_until_parked();
    let popup = cx.debug_bounds("menu-panel").unwrap();
    assert_eq!(popup.origin, origin + point(px(0.), px(4.)));
    assert!(popup.size.height >= px(28.));
}

#[gpui::test]
fn nested_search_restores_the_trigger_and_keeps_escape_inside_the_dialog(
    cx: &mut gpui::TestAppContext,
) {
    struct Dialog(Entity<Example>, Rc<Cell<bool>>);
    impl Render for Dialog {
        fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
            let closed = self.1.clone();
            crate::modal("dialog-search", "Settings")
                .child(self.0.clone())
                .on_dismiss(move |_, _, _| closed.set(true))
        }
    }
    let events = Rc::new(Cell::new(0));
    let closed = Rc::new(Cell::new(false));
    let (_, cx) = cx.add_window_view(|_, cx| {
        let menu = cx.new(|cx| Example {
            requested: false,
            input: cx.new(|cx| Filter(cx.focus_handle())),
            events: events.clone(),
        });
        Dialog(menu, closed.clone())
    });
    cx.simulate_resize(gpui::size(px(640.), px(640.)));
    cx.run_until_parked();
    let trigger = cx.debug_bounds("trigger").unwrap().center();
    cx.simulate_mouse_move(trigger, None, Default::default());
    cx.simulate_click(trigger, Default::default());
    cx.run_until_parked();
    assert_eq!(events.get(), 1);
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    assert!(!closed.get());
    events.set(0);
    // The restored trigger activates on release. simulate_keystrokes only sends KeyDown.
    cx.simulate_keystrokes("enter");
    cx.simulate_event(gpui::KeyUpEvent {
        keystroke: gpui::Keystroke::parse("enter").unwrap(),
    });
    cx.run_until_parked();
    assert_eq!(events.get(), 1);
    cx.simulate_keystrokes("down enter");
    cx.run_until_parked();
    assert_eq!(events.get(), 4);
    assert!(!closed.get());
    cx.simulate_keystrokes("escape");
    cx.run_until_parked();
    assert!(closed.get());
}

#[gpui::test]
fn form_selector_measures_the_trigger_and_limits_its_option_list(cx: &mut gpui::TestAppContext) {
    struct Form;
    impl Render for Form {
        fn render(&mut self, _: &mut Window, _: &mut gpui::Context<Self>) -> impl IntoElement {
            column().w(px(340.)).child(
                crate::pane::select_menu("choice", "Option")
                    .field(gpui::relative(1.))
                    .items((0..12).map(|i| {
                        menu_item(format!("Option {i}"))
                            .selected(i == 0)
                            .on_click(|_, _, _| {})
                    })),
            )
        }
    }
    let (_, cx) = cx.add_window_view(|_, _| Form);
    cx.simulate_resize(gpui::size(px(600.), px(600.)));
    cx.run_until_parked();
    let trigger = cx.debug_bounds("menu-trigger-choice").unwrap();
    assert_eq!(trigger.size, gpui::size(px(340.), px(32.)));
    cx.simulate_mouse_move(trigger.center(), None, Default::default());
    cx.simulate_click(trigger.center(), Default::default());
    cx.run_until_parked();
    let panel = cx.debug_bounds("menu-panel").unwrap();
    assert_eq!(panel.left(), trigger.left());
    assert_eq!(panel.top(), trigger.bottom() + px(4.));
    assert_eq!(panel.size, gpui::size(px(340.), px(282.)));
    assert_eq!(cx.debug_bounds("menu-item-0").unwrap().size.height, px(32.));
}
