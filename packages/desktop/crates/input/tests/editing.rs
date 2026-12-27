use gpui::{ClipboardItem, Entity, TestAppContext, VisualContext, VisualTestContext};
use harness_input::{Edit, TextInput};

fn editor(cx: &mut TestAppContext) -> (Entity<TextInput>, &mut VisualTestContext) {
    cx.update(harness_input::init);
    let (input, cx) = cx.add_window_view(|window, cx| TextInput::new("Message", window, cx));
    cx.focus(&input);
    cx.run_until_parked();
    (input, cx)
}

fn value(input: &Entity<TextInput>, cx: &mut VisualTestContext) -> String {
    cx.update(|_, cx| input.read(cx).value().to_owned())
}

#[gpui::test]
fn edit_menu_and_keyboard_share_clipboard_and_history(cx: &mut TestAppContext) {
    let (input, cx) = editor(cx);
    cx.simulate_keystrokes("a b c shift-left shift-left");
    cx.dispatch_action(Edit::Copy);
    assert_eq!(cx.read_from_clipboard().unwrap().text().unwrap(), "bc");
    cx.dispatch_action(Edit::Cut);
    assert_eq!(value(&input, cx), "a");
    cx.simulate_keystrokes(if cfg!(target_os = "macos") {
        "cmd-z"
    } else {
        "ctrl-z"
    });
    assert_eq!(value(&input, cx), "abc");
    cx.dispatch_action(Edit::Redo);
    assert_eq!(value(&input, cx), "a");
    cx.dispatch_action(Edit::Paste);
    assert_eq!(value(&input, cx), "abc");
    cx.dispatch_action(Edit::SelectAll);
    cx.write_to_clipboard(ClipboardItem::new_string("山\r\n🌍".into()));
    cx.dispatch_action(Edit::Paste);
    assert_eq!(value(&input, cx), "山\n🌍");
    cx.dispatch_action(Edit::Undo);
    assert_eq!(value(&input, cx), "abc");
    cx.write_to_clipboard(ClipboardItem::new_string(String::new()));
    cx.dispatch_action(Edit::Paste);
    assert_eq!(value(&input, cx), "abc");
    cx.dispatch_action(Edit::Redo);
    assert_eq!(value(&input, cx), "山\n🌍");
}

#[gpui::test]
fn word_shortcuts_extend_delete_and_restore_non_ascii_text(cx: &mut TestAppContext) {
    let (input, cx) = editor(cx);
    let word = if cfg!(target_os = "macos") {
        "alt"
    } else {
        "ctrl"
    };
    cx.write_to_clipboard(ClipboardItem::new_string("привет мир".into()));
    cx.dispatch_action(Edit::Paste);
    cx.simulate_keystrokes(&format!("shift-{word}-left"));
    cx.dispatch_action(Edit::Copy);
    assert_eq!(cx.read_from_clipboard().unwrap().text().unwrap(), "мир");
    cx.simulate_keystrokes(&format!("{word}-backspace"));
    assert_eq!(value(&input, cx), "привет ");
    cx.simulate_keystrokes(&format!("{word}-backspace"));
    assert_eq!(value(&input, cx), "");
    cx.dispatch_action(Edit::Undo);
    cx.dispatch_action(Edit::Undo);
    assert_eq!(value(&input, cx), "привет мир");
    cx.simulate_keystrokes(&format!("home {word}-delete"));
    assert_eq!(value(&input, cx), " мир");
}

#[gpui::test]
fn line_and_document_shortcuts_do_not_submit(cx: &mut TestAppContext) {
    let (input, cx) = editor(cx);
    cx.simulate_keystrokes("o n e shift-enter t w o");
    let keys = if cfg!(target_os = "macos") {
        "cmd-left shift-cmd-right"
    } else {
        "home shift-end"
    };
    cx.simulate_keystrokes(keys);
    cx.dispatch_action(Edit::Copy);
    assert_eq!(cx.read_from_clipboard().unwrap().text().unwrap(), "two");
    cx.simulate_keystrokes(if cfg!(target_os = "macos") {
        "cmd-up shift-cmd-down"
    } else {
        "ctrl-home shift-ctrl-end"
    });
    cx.dispatch_action(Edit::Cut);
    assert_eq!(
        cx.read_from_clipboard().unwrap().text().unwrap(),
        "one\ntwo"
    );
    assert_eq!(value(&input, cx), "");
}

#[gpui::test]
fn repeated_clicks_focus_and_select_a_word_then_a_line(cx: &mut TestAppContext) {
    use gpui::{Modifiers, MouseButton, MouseDownEvent, point, px};
    cx.update(harness_input::init);
    let (input, cx) = cx.add_window_view(|window, cx| TextInput::new("Message", window, cx));
    input.update_in(cx, |field, window, cx| {
        field.set_value("alpha beta\ngamma", window, cx)
    });
    cx.run_until_parked();
    let position = point(px(12.), px(14.));
    for (click_count, expected) in [(2, "alpha"), (3, "alpha beta")] {
        cx.simulate_event(MouseDownEvent {
            button: MouseButton::Left,
            position,
            click_count,
            ..Default::default()
        });
        cx.simulate_mouse_up(position, MouseButton::Left, Modifiers::none());
        cx.dispatch_action(Edit::Copy);
        assert_eq!(cx.read_from_clipboard().unwrap().text().unwrap(), expected);
    }
}

#[gpui::test]
fn single_line_paste_normalizes_line_breaks_as_one_undo_step(cx: &mut TestAppContext) {
    cx.update(harness_input::init);
    let (input, cx) = cx.add_window_view(|window, cx| TextInput::single_line("Name", window, cx));
    cx.focus(&input);
    cx.run_until_parked();
    cx.write_to_clipboard(ClipboardItem::new_string("one\r\ntwo\rthree".into()));
    cx.dispatch_action(Edit::Paste);
    assert_eq!(value(&input, cx), "one two three");
    cx.dispatch_action(Edit::Undo);
    assert_eq!(value(&input, cx), "");
}

#[gpui::test]
fn image_paste_forwards_the_item_without_replacing_selected_text(cx: &mut TestAppContext) {
    use harness_input::Pasted;
    let (input, cx) = editor(cx);
    let item = ClipboardItem::new_image(&gpui::Image::empty());
    let pasted = std::rc::Rc::new(std::cell::RefCell::new(Vec::new()));
    let sink = pasted.clone();
    cx.update(|_, cx| {
        cx.subscribe(&input, move |_, event: &Pasted, _| {
            sink.borrow_mut().push(event.0.clone());
        })
        .detach();
    });
    cx.simulate_keystrokes("a b shift-left");
    cx.write_to_clipboard(item.clone());
    cx.dispatch_action(Edit::Paste);
    assert_eq!(pasted.borrow().as_slice(), &[item]);
    assert_eq!(value(&input, cx), "ab");
    cx.dispatch_action(Edit::Copy);
    assert_eq!(cx.read_from_clipboard().unwrap().text().unwrap(), "b");
}

#[gpui::test]
fn token_replacement_respects_composition_selection_and_undo(cx: &mut TestAppContext) {
    use gpui::EntityInputHandler;
    let (input, cx) = editor(cx);
    input.update_in(cx, |field, window, cx| {
        field.set_value("🌍 /he later", window, cx);
        assert!(!field.replace(1..4, "broken", cx));
        assert!(!field.replace(5..100, "broken", cx));
        field.replace_and_mark_text_in_range(None, "你", Some(0..1), window, cx);
        assert!(field.composing());
        assert!(!field.replace(5..8, "/help", cx));
        assert_eq!(&field.value()[field.selection()], "你");
        field.replace_text_in_range(None, "", window, cx);
        assert!(!field.composing());
        assert!(field.replace(5..8, "/help", cx));
        assert_eq!(field.value(), "🌍 /help later");
        assert_eq!(field.cursor(), 10);
        assert_eq!(field.selection(), 10..10);
    });
    cx.dispatch_action(Edit::Undo);
    assert_eq!(value(&input, cx), "🌍 /he later");
}

#[gpui::test]
fn search_delegates_navigation_to_menu_but_keeps_text_editing(cx: &mut TestAppContext) {
    use gpui::{AppContext, Context, KeyDownEvent, Render, Window, div, prelude::*};

    struct Search {
        field: Entity<TextInput>,
        keys: Vec<String>,
    }

    impl Render for Search {
        fn render(&mut self, _: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
            div()
                .capture_key_down(cx.listener(|this, event: &KeyDownEvent, _, cx| {
                    if matches!(event.keystroke.key.as_str(), "down" | "up" | "enter") {
                        this.keys.push(event.keystroke.key.clone());
                        cx.stop_propagation();
                    }
                }))
                .child(self.field.clone())
        }
    }

    cx.update(harness_input::init);
    let (search, cx) = cx.add_window_view(|window, cx| Search {
        field: cx.new(|cx| TextInput::single_line("", window, cx).menu_search()),
        keys: vec![],
    });
    let field = cx.update(|_, cx| search.read(cx).field.clone());
    cx.focus(&field);
    cx.run_until_parked();
    cx.simulate_keystrokes("a b left down up enter");
    cx.update(|_, cx| {
        assert_eq!(search.read(cx).keys, ["down", "up", "enter"]);
        assert_eq!(field.read(cx).value(), "ab");
        assert_eq!(field.read(cx).cursor(), 1);
    });
}

#[gpui::test]
fn vertical_navigation_keeps_the_original_column_across_short_lines(cx: &mut TestAppContext) {
    let (input, cx) = editor(cx);
    input.update_in(cx, |field, window, cx| {
        field.set_value("abcdef\nx\nabcdef", window, cx);
    });
    cx.run_until_parked();
    cx.simulate_keystrokes("left left up");
    assert_eq!(cx.update(|_, cx| input.read(cx).cursor()), 8);
    cx.simulate_keystrokes("shift-up");
    assert_eq!(cx.update(|_, cx| input.read(cx).selection()), 4..8);
    cx.simulate_keystrokes("down down");
    assert_eq!(cx.update(|_, cx| input.read(cx).cursor()), 13);
    cx.simulate_keystrokes("up left up");
    assert_eq!(cx.update(|_, cx| input.read(cx).cursor()), 0);
}

#[cfg(target_os = "macos")]
#[gpui::test]
fn mac_text_shortcuts_move_extend_and_delete_in_the_focused_field(cx: &mut TestAppContext) {
    let (input, cx) = editor(cx);
    cx.simulate_keystrokes("a b c ctrl-a ctrl-f shift-ctrl-f");
    cx.dispatch_action(Edit::Copy);
    assert_eq!(cx.read_from_clipboard().unwrap().text().unwrap(), "b");
    cx.simulate_keystrokes("ctrl-d ctrl-e ctrl-h");
    assert_eq!(value(&input, cx), "a");
}

#[gpui::test]
fn multiline_forms_require_modified_enter_to_submit(cx: &mut TestAppContext) {
    cx.update(harness_input::init);
    let (input, cx) =
        cx.add_window_view(|window, cx| TextInput::new("", window, cx).submit_on_modifier());
    let submits = std::rc::Rc::new(std::cell::Cell::new(0));
    let sink = submits.clone();
    cx.update(|_, cx| {
        cx.subscribe(&input, move |_, _: &harness_input::Submit, _| {
            sink.set(sink.get() + 1);
        })
        .detach();
    });
    cx.focus(&input);
    cx.run_until_parked();
    cx.simulate_keystrokes("a enter b shift-enter c");
    assert_eq!(submits.get(), 0);
    assert_eq!(value(&input, cx), "a\nb\nc");
    cx.simulate_keystrokes(if cfg!(target_os = "macos") {
        "cmd-enter"
    } else {
        "ctrl-enter"
    });
    assert_eq!(submits.get(), 1);
    assert_eq!(value(&input, cx), "a\nb\nc");
}

#[gpui::test]
fn dragging_past_the_field_selects_to_the_edge_and_stops_on_release(cx: &mut TestAppContext) {
    use gpui::{Modifiers, MouseButton, point, px};
    let (input, cx) = editor(cx);
    cx.simulate_keystrokes("a b c");
    let start = point(px(10.), px(12.));
    let outside = point(px(20.), px(200.));
    cx.simulate_mouse_down(start, MouseButton::Left, Modifiers::none());
    cx.simulate_mouse_move(outside, MouseButton::Left, Modifiers::none());
    cx.simulate_mouse_up(outside, MouseButton::Left, Modifiers::none());
    assert_eq!(cx.update(|_, cx| input.read(cx).selection()), 0..3);
    cx.simulate_mouse_move(start, MouseButton::Left, Modifiers::none());
    assert_eq!(cx.update(|_, cx| input.read(cx).selection()), 0..3);
}

#[gpui::test]
fn ime_selection_accounts_for_normalized_crlf_and_commit_notifies_once(cx: &mut TestAppContext) {
    use gpui::EntityInputHandler;
    let (input, cx) = editor(cx);
    let changes = std::rc::Rc::new(std::cell::RefCell::new(Vec::new()));
    let sink = changes.clone();
    cx.update(|_, cx| {
        cx.subscribe(&input, move |field, _: &harness_input::Changed, cx| {
            sink.borrow_mut().push(field.read(cx).composing());
        })
        .detach();
    });
    input.update_in(cx, |field, window, cx| {
        field.replace_and_mark_text_in_range(None, "a\r\n🌍z", Some(3..5), window, cx);
        assert_eq!(field.value(), "a\n🌍z");
        assert_eq!(&field.value()[field.selection()], "🌍");
        assert_eq!(
            field.selected_text_range(false, window, cx).unwrap().range,
            2..4
        );
    });
    cx.simulate_keystrokes("backspace");
    assert_eq!(value(&input, cx), "a\n🌍z");
    input.update_in(cx, |field, window, cx| {
        field.unmark_text(window, cx);
        field.unmark_text(window, cx);
    });
    assert_eq!(changes.borrow().as_slice(), [true, false]);
    cx.dispatch_action(Edit::Undo);
    assert_eq!(value(&input, cx), "");
}
