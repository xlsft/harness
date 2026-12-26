//! Model catalog controls shared by main and side chat composers.
use gpui::{Context, div, prelude::*, px};
use harness_locales::tt;
use harness_ui::{Menu, MenuAnchor, MenuItem, Theme, menu, menu_item, row, tooltip};
use harness_wire::harness::{agent::v1::ModelInfo, llm::v1::Effort};

use super::fallback;

pub(crate) fn parse_effort(name: &str) -> Option<Effort> {
    Effort::from_str_name(&format!("EFFORT_{}", name.to_ascii_uppercase()))
}

pub(crate) fn effort_label(level: Effort) -> &'static str {
    match level {
        Effort::Unspecified => "",
        Effort::Low => tt("models.effort.low"),
        Effort::Medium => tt("composer.effort.medium"),
        Effort::High => tt("models.effort.high"),
        Effort::Xhigh => tt("composer.effort.extraHigh"),
        Effort::Max => tt("composer.effort.max"),
    }
}

pub(crate) fn fit_effort(current: Effort, model: &ModelInfo) -> Option<Effort> {
    model
        .efforts()
        .filter(|level| *level != Effort::Unspecified)
        .min_by_key(|level| (*level as i32).abs_diff(current as i32))
}

pub(super) fn option<T: 'static, V: Clone + 'static>(
    label: &str,
    detail: &str,
    value: V,
    selected: bool,
    cx: &Context<T>,
    on_select: impl Fn(&mut T, V, &mut Context<T>) + 'static,
) -> MenuItem {
    let mut item = menu_item(label.to_owned()).selected(selected);
    if !detail.is_empty() {
        item = item.description(detail.to_owned());
    }
    item.on_click(cx.listener(move |this, _, _, cx| {
        if !selected {
            on_select(this, value.clone(), cx);
        }
    }))
}

fn model_value(model: &ModelInfo) -> Option<String> {
    let tokens = model.context_window;
    if tokens <= 0 {
        return None;
    }
    let context = if tokens >= 1_000_000 {
        format!("{}M", (tokens as f64 / 100_000.).round() / 10.)
    } else {
        format!("{}k", (tokens as f64 / 1000.).round())
    };
    match (model.input_price, model.output_price) {
        (Some(input), Some(output)) if !model.local => {
            let price = if input == 0. && output == 0. {
                tt("models.price.free").to_owned()
            } else {
                let amount = |value: f64| {
                    format!("{value:.2}")
                        .trim_end_matches('0')
                        .trim_end_matches('.')
                        .to_owned()
                };
                format!("${} / ${}", amount(input), amount(output))
            };
            Some(format!("{context} · {price}"))
        }
        _ => Some(context),
    }
}

pub(super) fn model_item<T: 'static>(
    model: &ModelInfo,
    current: &str,
    cx: &Context<T>,
    on_select: impl Fn(&mut T, String, &mut Context<T>) + 'static,
) -> MenuItem {
    let name = fallback(&model.display_name, &model.id);
    let detail = if name == model.id {
        ""
    } else {
        fallback(&model.display_id, &model.id)
    };
    let item = option(
        name,
        detail,
        model.id.clone(),
        model.id == current,
        cx,
        on_select,
    );
    match model_value(model) {
        Some(value) => item.value(value),
        None => item,
    }
}

pub(crate) fn model_items<T: 'static>(
    models: &[ModelInfo],
    current: &str,
    remote: bool,
    cx: &Context<T>,
    on_select: impl Fn(&mut T, String, &mut Context<T>) + Clone + 'static,
) -> Vec<MenuItem> {
    models
        .iter()
        .filter(|m| !remote || !m.local)
        .map(|model| model_item(model, current, cx, on_select.clone()))
        .collect()
}

pub(crate) fn effort_items<T: 'static>(
    model: &ModelInfo,
    current: Option<Effort>,
    cx: &Context<T>,
    on_select: impl Fn(&mut T, Effort, &mut Context<T>) + Clone + 'static,
) -> Vec<MenuItem> {
    model
        .efforts()
        .filter(|level| *level != Effort::Unspecified)
        .map(|level| {
            option(
                effort_label(level),
                if level == model.default_effort() {
                    tt("common.label.recommended")
                } else {
                    ""
                },
                level,
                current == Some(level),
                cx,
                on_select.clone(),
            )
        })
        .collect()
}

pub(crate) fn picker(
    id: &'static str,
    label: &str,
    title: &'static str,
    choices: Vec<MenuItem>,
    disabled: bool,
) -> Menu {
    let theme = Theme::current();

    let disabled = disabled || choices.is_empty();
    let effort = id.ends_with("-effort");
    let maximum = effort && choices.len() > 1 && choices.last().is_some_and(MenuItem::is_selected);
    let trigger = row()
        .gap(px(5.))
        .id(id)
        .debug_selector(move || id.to_owned())
        .px(px(8.))
        .h(px(24.))
        .line_height(px(24.))
        .text_size(px(11.5))
        .truncate()
        .max_w(px(if id.ends_with("-model") { 210. } else { 110. }))
        .text_color(if disabled {
            theme.dimmed
        } else if maximum {
            theme.accent
        } else {
            theme.strong
        })
        .when(!disabled, |view| view.hover(|view| view.bg(theme.hover)))
        .tooltip(tooltip(title))
        .child(div().truncate().child(fallback(label, title).to_owned()));
    let menu = menu(gpui::SharedString::from(format!("picker-{id}")), trigger)
        .width(if id.ends_with("-model") {
            420.
        } else if effort {
            240.
        } else {
            340.
        })
        .anchor(MenuAnchor::TopRight)
        .disabled(disabled)
        .items(choices);
    if effort { menu.range(title) } else { menu }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn context_and_price_follow_catalog_presence_and_locality() {
        let mut model = ModelInfo {
            input_price: Some(0.),
            output_price: Some(0.),
            ..Default::default()
        };
        assert_eq!(model_value(&model), None);
        model.context_window = 128_400;
        assert_eq!(
            model_value(&model),
            Some(format!("128k · {}", tt("models.price.free")))
        );
        model.context_window = 1_250_000;
        model.input_price = Some(0.1251);
        model.output_price = Some(10.);
        assert_eq!(model_value(&model).as_deref(), Some("1.3M · $0.13 / $10"));
        model.local = true;
        assert_eq!(model_value(&model).as_deref(), Some("1.3M"));
        model.local = false;
        model.output_price = None;
        assert_eq!(model_value(&model).as_deref(), Some("1.3M"));
    }
}
