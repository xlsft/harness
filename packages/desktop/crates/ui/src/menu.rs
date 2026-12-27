mod range;

use std::{cell::Cell, rc::Rc};

use gpui::{
    AnyElement, App, Bounds, ClickEvent, Corner, ElementId, Entity, FocusHandle, Focusable,
    KeyDownEvent, Pixels, RenderOnce, ScrollHandle, SharedString, Window, anchored, canvas, div,
    point, prelude::*, px,
};

use crate::{Theme, column, group_action, icon, list_row, row, tooltip};

type Leading = Box<dyn Fn(&str) -> AnyElement>;
type Field = Box<dyn FnOnce(&App) -> (AnyElement, FocusHandle)>;

fn field<V: Render + Focusable>(input: Entity<V>) -> Field {
    Box::new(move |cx| {
        let focus = input.focus_handle(cx);
        (input.into_any_element(), focus)
    })
}

type Handler = Box<dyn Fn(&ClickEvent, &mut Window, &mut App)>;

/// Preferred opening direction and horizontal alignment relative to the trigger.
#[derive(Clone, Copy)]
pub enum MenuAnchor {
    /// Above the trigger, with left edges aligned.
    TopLeft,
    /// Above the trigger, with right edges aligned.
    TopRight,
    /// Below the trigger, with left edges aligned.
    BottomLeft,
    /// Below the trigger, with right edges aligned.
    BottomRight,
    /// Beside the trigger, with top edges aligned. Flip left if needed.
    RightStart,
}

#[derive(Clone)]
enum Value {
    Text(SharedString),
    Badge(SharedString),
}

/// One localized command or informational label within a menu.
pub struct MenuItem {
    label: SharedString,
    description: Option<SharedString>,
    value: Option<Value>,
    current: bool,
    leading: Option<Leading>,
    trailing: Option<AnyElement>,
    section: Option<SharedString>,
    glyph: Option<&'static str>,
    selector: Option<&'static str>,
    confirmation: Option<SharedString>,
    nested: bool,
    selected: bool,
    danger: bool,
    label_color: Option<gpui::Rgba>,
    separated: bool,
    disabled: bool,
    handler: Option<Handler>,
}

/// Reserve a non-interactive command row while the owner resolves its choices.
pub fn menu_loading(label: impl Into<SharedString>) -> MenuItem {
    menu_item(label).icon("loading").disabled(true)
}

/// Create an informational row. Attaching an action makes the row selectable.
pub fn menu_item(label: impl Into<SharedString>) -> MenuItem {
    MenuItem {
        label: label.into(),
        description: None,
        value: None,
        current: false,
        leading: None,
        trailing: None,
        section: None,
        glyph: None,
        selector: None,
        confirmation: None,
        nested: false,
        selected: false,
        danger: false,
        label_color: None,
        separated: false,
        disabled: false,
        handler: None,
    }
}

impl MenuItem {
    /// Render an owner-provided leading element from the label only while the menu is open.
    pub fn leading<E: IntoElement>(mut self, render: impl Fn(&str) -> E + 'static) -> Self {
        self.leading = Some(Box::new(move |label| render(label).into_any_element()));
        self
    }

    /// Add the name of a Harness icon to the leading slot.
    pub fn icon(mut self, name: &'static str) -> Self {
        self.glyph = Some(name);
        self
    }

    /// Display supporting text under the command.
    pub fn description(mut self, description: impl Into<SharedString>) -> Self {
        self.description = Some(description.into());
        self
    }

    /// Group this entry under a non-selectable heading.
    pub fn section(mut self, title: impl Into<SharedString>) -> Self {
        self.section = Some(title.into());
        self
    }

    /// Show a secondary value inside the clickable row.
    pub fn value(mut self, value: impl Into<SharedString>) -> Self {
        self.value = Some(Value::Text(value.into()));
        self
    }

    /// Highlight the current navigation destination without a check mark.
    pub fn current(mut self, current: bool) -> Self {
        self.current = current;
        self
    }

    /// Render a compact outlined label inside the row's clickable area.
    pub fn badge(mut self, label: impl Into<SharedString>) -> Self {
        self.value = Some(Value::Badge(label.into()));
        self
    }

    /// Attach an independent control that leaves the menu open when activated.
    pub fn trailing(mut self, control: impl IntoElement) -> Self {
        self.trailing = Some(control.into_any_element());
        self
    }

    /// Supply a stable selector for GPUI layout and keyboard tests.
    pub fn debug_id(mut self, id: &'static str) -> Self {
        self.selector = Some(id);
        self
    }

    /// Show a trailing check mark for the current value.
    pub fn selected(mut self, selected: bool) -> Self {
        self.selected = selected;
        self
    }

    /// Whether this option is the current choice.
    pub fn is_selected(&self) -> bool {
        self.selected
    }

    /// Tint this label without changing its description.
    pub fn label_color(mut self, color: gpui::Rgba) -> Self {
        self.label_color = Some(color);
        self
    }

    /// Begin a new command group with a separator.
    pub fn separated(mut self) -> Self {
        self.separated = true;
        self
    }

    /// Mark a destructive command.
    pub fn danger(mut self) -> Self {
        self.danger = true;
        self
    }

    /// Request a second activation with an explicit confirmation label.
    pub fn confirm(mut self, label: impl Into<SharedString>) -> Self {
        self.confirmation = Some(label.into());
        self
    }

    /// Present the confirmation as a single explicit submenu command.
    pub(crate) fn confirm_child(mut self, label: impl Into<SharedString>) -> Self {
        self.nested = true;
        self.confirm(label)
    }

    /// Skip unavailable commands during pointer and keyboard navigation.
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// Execute a command after dismissing its menu.
    pub fn on_click(
        mut self,
        handler: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.handler = Some(Box::new(handler));
        self
    }

    fn enabled(&self) -> bool {
        !self.disabled && self.handler.is_some()
    }
}

type Items = Vec<Option<MenuItem>>;

/// A window-local popup that follows its trigger, dismisses on blur and supports keyboard selection.
#[derive(IntoElement)]
pub struct Menu {
    id: ElementId,
    trigger: AnyElement,
    search: Option<Field>,
    footer: Option<Field>,
    range: Option<SharedString>,
    on_open: Option<Handler>,
    request_open: bool,
    context: bool,
    scope: u64,
    restore: Option<FocusHandle>,
    anchor: MenuAnchor,
    items: Items,
    disabled: bool,
    width: f32,
    field: Option<gpui::Length>,
}

/// Attach a dropdown to a passive trigger. The menu owns click handling and focus.
pub fn menu(id: impl Into<ElementId>, trigger: impl IntoElement) -> Menu {
    Menu {
        id: id.into(),
        trigger: trigger.into_any_element(),
        search: None,
        footer: None,
        range: None,
        on_open: None,
        request_open: false,
        context: false,
        scope: 0,
        restore: None,
        anchor: MenuAnchor::BottomRight,
        items: Vec::new(),
        disabled: false,
        width: 224.,
        field: None,
    }
}

impl Menu {
    /// Open on secondary click and leave primary activation to the enclosed control.
    pub fn context(mut self) -> Self {
        self.context = true;
        self.anchor = MenuAnchor::BottomLeft;
        self
    }

    /// Dismiss the old command list when its target collection changes.
    pub(crate) fn context_scope(mut self, scope: u64, restore: Option<FocusHandle>) -> Self {
        self.scope = scope;
        self.restore = restore;
        self
    }

    /// Set the preferred side and alignment. The panel flips when space is limited.
    pub fn anchor(mut self, anchor: MenuAnchor) -> Self {
        self.anchor = anchor;
        self
    }

    /// Set panel width in logical pixels, constrained by the window.
    pub fn width(mut self, width: f32) -> Self {
        self.width = width;
        self
    }

    /// Style a form selector and align its list with the measured field width.
    pub fn field(mut self, width: impl Into<gpui::Length>) -> Self {
        self.field = Some(width.into());
        self.anchor = MenuAnchor::BottomLeft;
        self
    }

    /// Disable the entire menu and exclude it from keyboard traversal.
    pub fn disabled(mut self, disabled: bool) -> Self {
        self.disabled = disabled;
        self
    }

    /// Present ordered choices as a single discrete slider. The item's
    /// description identifies and annotates the recommended setting.
    pub fn range(mut self, title: impl Into<SharedString>) -> Self {
        self.range = Some(title.into());
        self
    }

    /// Pin an owner-managed filter above the scrollable command list.
    pub fn search<V: Render + Focusable>(mut self, input: Entity<V>) -> Self {
        self.search = Some(field(input));
        self
    }

    /// Pin an independently submitted field below the choices. Escape dismisses the menu.
    pub fn footer<V: Render + Focusable>(mut self, input: Entity<V>) -> Self {
        self.footer = Some(field(input));
        self
    }

    /// Open through the same focus and selection path as the trigger on a one-shot request.
    pub fn request_open(mut self, requested: bool) -> Self {
        self.request_open = requested;
        self
    }

    /// Refresh data or clear a persistent filter when opening the menu.
    pub fn on_open(
        mut self,
        handler: impl Fn(&ClickEvent, &mut Window, &mut App) + 'static,
    ) -> Self {
        self.on_open = Some(Box::new(handler));
        self
    }

    /// Append a single command.
    pub fn item(mut self, item: MenuItem) -> Self {
        if item.separated && self.items.last().is_some_and(Option::is_some) {
            self = self.separator();
        }
        self.items.push(Some(item));
        self
    }

    /// Append a collection of commands in display order.
    pub fn items(self, items: impl IntoIterator<Item = MenuItem>) -> Self {
        items.into_iter().fold(self, Self::item)
    }

    /// Begin a new group of commands.
    pub fn separator(mut self) -> Self {
        self.items.push(None);
        self
    }
}

struct State {
    focus: FocusHandle,
    bounds: Rc<Cell<Bounds<Pixels>>>,
    context_point: Option<gpui::Point<Pixels>>,
    scope: u64,
    anchors: Rc<std::cell::RefCell<Vec<Bounds<Pixels>>>>,
    scroll: ScrollHandle,
    open: bool,
    active: Option<usize>,
    dragging: Option<usize>,
    confirming: Option<(usize, SharedString)>,
}

impl State {
    fn confirmed(&self, index: usize, item: &MenuItem) -> bool {
        self.confirming
            .as_ref()
            .is_some_and(|(i, label)| *i == index && *label == item.label)
    }

    fn submenu(&self, items: &Items) -> Option<usize> {
        let (index, _) = self.confirming.as_ref()?;
        let item = items.get(*index)?.as_ref()?;
        (item.nested && self.confirmed(*index, item)).then_some(*index)
    }

    fn close(&mut self, cx: &mut gpui::Context<Self>) {
        if self.open {
            self.open = false;
            self.context_point = None;
            self.confirming = None;
            self.active = None;
            self.dragging = None;
            cx.notify();
        }
    }

    fn highlight(&mut self, index: Option<usize>, cx: &mut gpui::Context<Self>) {
        self.open = true;
        self.active = index;
        self.confirming = None;
        if let Some(i) = index {
            self.scroll.scroll_to_item(i);
        }
        cx.notify();
    }
}

fn navigate(items: &Items, current: Option<usize>, key: &str) -> Option<usize> {
    let mut enabled = items
        .iter()
        .enumerate()
        .filter_map(|(i, item)| item.as_ref().filter(|item| item.enabled()).map(|_| i));
    match key {
        "home" => enabled.next(),
        "end" => enabled.next_back(),
        "down" => enabled
            .clone()
            .find(|&i| current.is_none_or(|c| i > c))
            .or_else(|| enabled.next()),
        "up" => enabled
            .clone()
            .rfind(|&i| current.is_none_or(|c| i < c))
            .or_else(|| enabled.next_back()),
        _ => None,
    }
}

fn activate(
    state: &Entity<State>,
    item: &MenuItem,
    index: usize,
    event: &ClickEvent,
    window: &mut Window,
    cx: &mut App,
) {
    cx.stop_propagation();
    let Some(handler) = item.handler.as_ref().filter(|_| !item.disabled) else {
        return;
    };
    if item.confirmation.is_some() && !state.read(cx).confirmed(index, item) {
        state.update(cx, |menu, cx| {
            menu.highlight(Some(index), cx);
            menu.confirming = Some((index, item.label.clone()));
        });
        return;
    }
    let focus = &state.read(cx).focus;
    if focus.contains_focused(window, cx) {
        focus.focus(window);
    }
    state.update(cx, State::close);
    handler(event, window, cx);
}

fn render_entry(
    items: &Rc<Items>,
    i: usize,
    trailing: Option<AnyElement>,
    state: &Entity<State>,
    current: &State,
    child: bool,
    field: bool,
) -> AnyElement {
    let theme = Theme::current();

    let Some(item) = &items[i] else {
        return div()
            .h(px(1.))
            .flex_none()
            .my(px(4.))
            .bg(theme.line)
            .into_any_element();
    };
    let label = item
        .confirmation
        .as_ref()
        .filter(|_| (!item.nested || child) && current.confirmed(i, item))
        .unwrap_or(&item.label);
    let tint = if item.disabled {
        theme.muted
    } else if item.danger {
        theme.bad
    } else {
        item.label_color.unwrap_or(theme.text)
    };
    let mut entry = list_row(("menu-item", i))
        .group("menu-item")
        .debug_selector(|| {
            if child {
                return "menu-confirmation".into();
            }
            item.selector
                .map_or_else(|| format!("menu-item-{i}"), str::to_owned)
        })
        .when(current.active == Some(i) || item.current, |row| {
            row.bg(theme.raised)
        })
        .text_color(tint)
        .when(field, |row| {
            row.h(px(32.))
                .gap(px(8.))
                .pl(px(8.))
                .pr(px(10.))
                .when(theme.control_radius == px(0.), |row| {
                    row.border_l_2().border_color(if item.selected {
                        theme.accent
                    } else {
                        gpui::Rgba::default()
                    })
                })
                .when(item.selected, |row| {
                    row.bg(theme.raised).text_color(theme.strong)
                })
        })
        .tooltip(tooltip(item.description.as_ref().unwrap_or(label).clone()))
        .when_some(item.leading.as_ref(), |row, render| {
            row.child(render(label.as_ref()))
        })
        .when_some(item.glyph, |row, glyph| {
            row.child(crate::status_icon("menu-state", glyph, 14., tint))
        })
        .when(item.description.is_some(), |row| row.h(px(44.)))
        .child(
            column()
                .min_w_0()
                .flex_1()
                .child(div().truncate().child(label.clone()))
                .when_some(item.description.clone(), |col, description| {
                    col.child(
                        div()
                            .truncate()
                            .text_size(px(11.))
                            .text_color(theme.muted)
                            .child(description),
                    )
                }),
        )
        .when_some(item.value.clone(), |row, value| {
            let label = div().flex_none();
            row.child(match value {
                Value::Text(text) => label.text_size(px(12.)).text_color(theme.muted).child(text),
                Value::Badge(text) => label
                    .px_1()
                    .border_1()
                    .border_color(theme.accent)
                    .text_size(px(10.))
                    .line_height(px(14.))
                    .text_color(theme.accent)
                    .child(text),
            })
        })
        .when(item.selected && !field, |row| {
            row.child(icon("check", 14., theme.accent))
        });
    if item.nested && !child {
        let anchors = current.anchors.clone();
        let hover_state = state.clone();
        let hover_items = items.clone();
        entry = entry
            .relative()
            .child(icon("right", 12., tint))
            .child(
                canvas(
                    |_, _, _| (),
                    move |bounds, _, _, _| {
                        let mut rows = anchors.borrow_mut();
                        if rows.len() <= i {
                            rows.resize(i + 1, Bounds::default());
                        }
                        rows[i] = bounds;
                    },
                )
                .absolute()
                .inset_0(),
            )
            .on_hover(move |hovered, window, cx| {
                if *hovered
                    && let Some(item) = &hover_items[i]
                    && !hover_state.read(cx).confirmed(i, item)
                {
                    activate(&hover_state, item, i, &ClickEvent::default(), window, cx);
                }
            });
    }
    if item.enabled() {
        let state = state.clone();
        let items = items.clone();
        entry = crate::folder_action(entry, crate::RowFocus::Group).on_click(
            move |event, window, cx| {
                if let Some(item) = &items[i] {
                    if item.nested && state.read(cx).confirmed(i, item) != child {
                        cx.stop_propagation();
                        return;
                    }
                    activate(&state, item, i, event, window, cx);
                }
            },
        );
    }
    if let Some(control) = trailing {
        entry = entry.child(
            div()
                .id("trailing")
                .on_click(|_, _, cx| cx.stop_propagation())
                .child(control),
        );
    }
    if let Some(section) = &item.section {
        return column()
            .flex_none()
            .child(crate::pane::section(section.clone()).h(px(24.)))
            .child(entry)
            .into_any_element();
    }
    entry.into_any_element()
}

fn panel_surface(id: &'static str, width: Pixels, field: bool) -> gpui::Stateful<gpui::Div> {
    let theme = Theme::current();
    column()
        .id(id)
        .debug_selector(|| id.into())
        .occlude()
        .bg(theme.hover)
        .border_1()
        .border_color(theme.line_strong)
        .rounded(theme.box_radius)
        .shadow_lg()
        .when(!field, |panel| panel.p_1())
        .w(width)
        .on_click(|_, _, cx| cx.stop_propagation())
}

impl RenderOnce for Menu {
    fn render(self, window: &mut Window, cx: &mut App) -> impl IntoElement {
        let theme = Theme::current();

        let mut entries = self.items;
        let trailing = entries
            .iter_mut()
            .map(|entry| entry.as_mut().and_then(|item| item.trailing.take()))
            .collect::<Vec<_>>();
        let items = Rc::new(entries);
        let (footer, footer_focus) = self.footer.map(|field| field(cx)).unzip();
        let (search, search_focus) = self.search.map(|search| search(cx)).unzip();
        let state = window.use_keyed_state(self.id.clone(), cx, |window, cx| {
            let focus = cx
                .focus_handle()
                .tab_stop(!self.context || self.restore.is_none());
            cx.on_focus_out(&focus, window, |menu: &mut State, _, _, cx| menu.close(cx))
                .detach();
            State {
                focus,
                bounds: Rc::default(),
                context_point: None,
                scope: 0,
                anchors: Rc::default(),
                scroll: ScrollHandle::new(),
                open: false,
                active: None,
                dragging: None,
                confirming: None,
            }
        });
        let bounds = state.read(cx).bounds.clone();
        let field = self.field.is_some();
        let mut trigger = row()
            .debug_selector(|| format!("menu-trigger-{}", self.id))
            .id(self.id)
            .min_w_0()
            .relative()
            .when(self.context, |trigger| trigger.h_full().flex_none())
            .when_some(self.field, |trigger, width| {
                trigger
                    .w(width)
                    .max_w_full()
                    .flex_none()
                    .h(px(32.))
                    .px(px(10.))
                    .text_size(px(12.5))
                    .text_color(theme.strong)
                    .bg(theme.ground)
                    .border_1()
                    .border_color(if state.read(cx).open {
                        theme.accent
                    } else {
                        theme.line_strong
                    })
                    .rounded(theme.control_radius)
            })
            .child(self.trigger)
            .child(
                canvas(
                    |_, _, _| (),
                    move |rect, _, _, _| {
                        // The absolute canvas measures inside the selector's one-pixel border.
                        bounds.set(if field { rect.dilate(px(1.)) } else { rect });
                    },
                )
                .absolute()
                .inset_0(),
            );
        if state.read(cx).open && (self.disabled || state.read(cx).scope != self.scope) {
            if state.read(cx).focus.is_focused(window)
                && let Some(focus) = &self.restore
            {
                focus.focus(window);
            }
            state.update(cx, State::close);
        }
        if self.disabled || (items.is_empty() && search.is_none() && footer.is_none()) {
            return trigger;
        }
        let current = state.read(cx);
        let slider = self.range.is_some();
        // Submenu rows share the root's keyboard owner. No second tab stop or
        // independent capture listener may commit the underlying command.
        let viewport = window.viewport_size();
        let width = px(self.width).min(viewport.width - px(16.));
        let mut child_bounds = None;
        let submenu = current.submenu(&items).and_then(|i| {
            let rect = *current.anchors.borrow().get(i)?;
            let right = rect.right() + px(8.);
            let left = rect.left() - px(8.);
            let available = (viewport.width - right).max(left);
            let width = width.min(available.max(px(104.)));
            let (x, corner) = if right + width <= viewport.width || left < width {
                (right, Corner::TopLeft)
            } else {
                (left, Corner::TopRight)
            };
            let bounds = Rc::new(Cell::new(Bounds::default()));
            child_bounds = Some(bounds.clone());
            let child = panel_surface("menu-child", width, false)
                .relative()
                .child(render_entry(&items, i, None, &state, current, true, false))
                .child(
                    canvas(|_, _, _| (), move |rect, _, _, _| bounds.set(rect))
                        .absolute()
                        .inset_0(),
                );
            Some(crate::layer::layer(
                anchored()
                    .position(point(x, rect.top() - px(5.)))
                    .anchor(corner)
                    .child(child),
            ))
        });
        let nested = current.open && crate::layer::nested(cx);
        let detached_search = nested && search_focus.is_some();
        let panel = current.open.then(|| {
            let rect = current.context_point.map_or_else(
                || current.bounds.get(),
                |origin| Bounds {
                    origin,
                    size: Default::default(),
                },
            );
            let above = matches!(self.anchor, MenuAnchor::TopLeft | MenuAnchor::TopRight);
            let right = matches!(self.anchor, MenuAnchor::TopRight | MenuAnchor::BottomRight);
            let top = rect.top() - px(4.);
            let bottom = window.viewport_size().height - rect.bottom() - px(4.);
            let height = if slider {
                px(range::HEIGHT)
            } else {
                let filter_height = match (search.is_some(), field) {
                    (false, _) => 0.,
                    (true, true) => 32.,
                    (true, false) => 38.,
                };
                let footer_height = if footer.is_some() { 38. } else { 0. };
                items
                    .iter()
                    .fold(px(10. + filter_height + footer_height), |h, item| {
                        h + match item {
                            None => px(9.),
                            Some(item) => {
                                let label = if item.description.is_some() {
                                    44.
                                } else if field {
                                    32.
                                } else {
                                    28.
                                };
                                px(label + if item.section.is_some() { 24. } else { 0. })
                            }
                        }
                    })
                    .min(px(if field {
                        280. + 2. + filter_height
                    } else {
                        380.
                    }))
            };
            let above = if above {
                top >= height || top >= bottom
            } else {
                bottom < height && top > bottom
            };
            let corner = match (above, right) {
                (true, true) => Corner::BottomRight,
                (true, false) => Corner::BottomLeft,
                (false, true) => Corner::TopRight,
                (false, false) => Corner::TopLeft,
            };
            let position = point(
                if right { rect.right() } else { rect.left() },
                if above { top } else { rect.bottom() + px(4.) },
            );
            let (position, corner, max_height) = if matches!(self.anchor, MenuAnchor::RightStart) {
                let right = rect.right() + px(4.);
                let left = rect.left() - px(4.);
                let (x, corner) = if right + px(self.width) <= window.viewport_size().width
                    || left < px(self.width)
                {
                    (right, Corner::TopLeft)
                } else {
                    (left, Corner::TopRight)
                };
                (
                    point(x, rect.top()),
                    corner,
                    window.viewport_size().height - px(16.),
                )
            } else {
                (position, corner, top.max(bottom) - px(8.))
            };
            let width = if field {
                rect.size.width.max(px(220.))
            } else {
                px(self.width)
            };
            let popup = panel_surface("menu-panel", width.min(viewport.width - px(16.)), field)
                .max_h(height.min(max_height))
                .when_some(search, |panel, input| {
                    panel.child(
                        div()
                            .flex_none()
                            .when_else(field, |view| view.h(px(32.)), |view| view.h(px(38.)).p_1())
                            .child(input),
                    )
                })
                .on_mouse_down_out({
                    let state = state.clone();
                    move |event, _, cx| {
                        if !state.read(cx).bounds.get().contains(&event.position)
                            && !child_bounds
                                .as_ref()
                                .is_some_and(|bounds| bounds.get().contains(&event.position))
                        {
                            state.update(cx, State::close);
                        }
                    }
                })
                .child(if let Some(title) = self.range {
                    range::panel(title, &items, &state, current)
                } else {
                    column()
                        .id("menu-entries")
                        .when(field, |list| list.p_1())
                        .min_h_0()
                        .overflow_y_scroll()
                        .track_scroll(&current.scroll)
                        .children(trailing.into_iter().enumerate().map(|(i, control)| {
                            render_entry(&items, i, control, &state, current, false, field)
                        }))
                        .into_any_element()
                })
                .when_some(footer, |panel, input| {
                    panel.child(
                        div()
                            .debug_selector(|| "menu-footer".into())
                            .flex_none()
                            .h(px(38.))
                            .p_1()
                            .child(input),
                    )
                });
            (position, corner, popup)
        });
        let open = {
            let state = state.clone();
            let search_focus = search_focus.clone();
            let handler = self.on_open;
            Rc::new(
                move |event: &ClickEvent,
                      index: Option<usize>,
                      window: &mut Window,
                      cx: &mut App| {
                    search_focus
                        .as_ref()
                        .unwrap_or(&state.read(cx).focus)
                        .focus(window);
                    state.update(cx, |menu, cx| {
                        menu.scope = self.scope;
                        menu.highlight(index, cx);
                    });
                    if let Some(handler) = &handler {
                        handler(event, window, cx);
                    }
                },
            )
        };
        let first = if matches!(self.anchor, MenuAnchor::RightStart) {
            items
                .iter()
                .position(|item| item.as_ref().is_some_and(|i| i.current && i.enabled()))
        } else if search_focus.is_some() {
            navigate(&items, None, "home")
        } else {
            items
                .iter()
                .position(|item| item.as_ref().is_some_and(|i| i.selected && i.enabled()))
                .or_else(|| navigate(&items, None, "home"))
        };
        let focus = current.focus.clone();
        if self.request_open && !current.open {
            let open = open.clone();
            window.defer(cx, move |window, cx| {
                open(&ClickEvent::default(), first, window, cx)
            });
        }
        if self.context {
            let open = open.clone();
            let state = state.clone();
            trigger = trigger.on_mouse_down(gpui::MouseButton::Right, move |event, window, cx| {
                cx.stop_propagation();
                state.update(cx, |menu, _| menu.context_point = Some(event.position));
                open(&ClickEvent::default(), first, window, cx);
            });
        } else if field {
            trigger = trigger
                .cursor_pointer()
                .hover(|style| style.border_color(theme.line));
        } else {
            trigger = group_action(trigger);
        }
        let keys = {
            let open = open.clone();
            let state = state.clone();
            let items = items.clone();
            move |event: &KeyDownEvent, window: &mut Window, cx: &mut App| {
                let key = event.keystroke.key.as_str();
                let current = state.read(cx);
                if self.context
                    && !current.open
                    && self.restore.is_some()
                    && (key == "contextmenu" || (key == "f10" && event.keystroke.modifiers.shift))
                {
                    if !event.is_held {
                        open(&ClickEvent::default(), first, window, cx);
                    }
                    cx.stop_propagation();
                    return;
                }
                // A context trigger may contain a focused editor or terminal with its own navigation.
                if self.context && !current.open && !current.focus.is_focused(window) {
                    return;
                }
                let editing = search_focus
                    .as_ref()
                    .is_some_and(|focus| focus.is_focused(window));
                if current.open && key == "enter" && event.is_held {
                    cx.stop_propagation();
                    return;
                }
                if let Some(index) = current.submenu(&items) {
                    match key {
                        "escape" | "left" => {
                            state.update(cx, |menu, cx| menu.highlight(Some(index), cx))
                        }
                        "enter" => {
                            if let Some(item) = &items[index] {
                                activate(&state, item, index, &ClickEvent::default(), window, cx);
                            }
                        }
                        "right" | "home" | "end" | "up" | "down" => {}
                        _ => return,
                    }
                } else if key == "right"
                    && current.open
                    && let Some(index) = current.active
                    && let Some(Some(item)) = items.get(index)
                    && item.nested
                {
                    activate(&state, item, index, &ClickEvent::default(), window, cx);
                } else if current.open && (key == "escape" || (detached_search && key == "tab")) {
                    self.restore
                        .as_ref()
                        .unwrap_or(&current.focus)
                        .focus(window);
                    state.update(cx, State::close);
                } else if footer_focus
                    .as_ref()
                    .is_some_and(|focus| focus.is_focused(window))
                {
                    return;
                } else if slider && current.open {
                    if !range::key(&items, key, window, cx) {
                        return;
                    }
                } else if (editing || (self.context && current.open)) && key == "enter" {
                    let active = current
                        .active
                        .filter(|i| {
                            items
                                .get(*i)
                                .is_some_and(|item| item.as_ref().is_some_and(MenuItem::enabled))
                        })
                        .or_else(|| navigate(&items, None, "home"));
                    if let Some(index) = active
                        && let Some(item) = &items[index]
                    {
                        current.focus.focus(window);
                        activate(&state, item, index, &ClickEvent::default(), window, cx);
                    }
                } else if editing
                    && (key.chars().count() == 1 || matches!(key, "backspace" | "delete" | "space"))
                {
                    // An old keyboard index refers to the previous filter.
                    state.update(cx, |menu, cx| menu.highlight(None, cx));
                    return;
                } else if editing && matches!(key, "home" | "end") {
                    return;
                } else if let Some(index) = navigate(&items, current.active, key) {
                    if current.open {
                        state.update(cx, |menu, cx| menu.highlight(Some(index), cx));
                    } else {
                        open(&ClickEvent::default(), Some(index), window, cx);
                    }
                } else {
                    return;
                }
                cx.stop_propagation();
            }
        };
        // Nested overlays are siblings in GPUI's dispatch tree. Move the key scope
        // with the focused editor until the menu returns focus to its trigger.
        let panel = panel.map(|(position, corner, popup)| {
            let popup = popup.when(detached_search, |popup| {
                popup.track_focus(&focus).capture_key_down(keys.clone())
            });
            let popup = anchored().position(position).anchor(corner).child(popup);
            if nested {
                crate::layer::layer(popup).into_any_element()
            } else {
                gpui::deferred(popup).with_priority(1).into_any_element()
            }
        });
        trigger = trigger
            .when(!detached_search, |trigger| {
                trigger.track_focus(&focus).capture_key_down(keys)
            })
            .rounded(theme.control_radius)
            .focus(|style| {
                if field {
                    style.border_color(theme.accent)
                } else {
                    style.bg(theme.raised)
                }
            })
            .on_click(move |event, window, cx| {
                if self.context && !matches!(event, ClickEvent::Keyboard(_)) {
                    state.update(cx, State::close);
                    return;
                }
                cx.stop_propagation();
                let current = state.read(cx);
                if current.open {
                    if !slider
                        && matches!(event, ClickEvent::Keyboard(_))
                        && let Some(index) = current.active
                        && let Some(Some(item)) = items.get(index)
                    {
                        activate(&state, item, index, event, window, cx);
                    } else {
                        state.update(cx, State::close);
                    }
                } else {
                    open(event, first, window, cx);
                }
            });
        trigger.children(panel).children(submenu)
    }
}

#[cfg(test)]
mod tests;
