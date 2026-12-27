//! GPUI rejects deferred draws scheduled inside another deferred draw.
//! Collect nested window overlays during layout and submit them together
//! from the outermost overlay, after their anchors have been measured.
use gpui::{
    AnyElement, App, Bounds, Element, Global, GlobalElementId, InspectorElementId, IntoElement,
    LayoutId, Pixels, Window,
};

#[derive(Default)]
struct Pending(Option<std::collections::VecDeque<AnyElement>>);
impl Global for Pending {}

pub(crate) fn nested(cx: &App) -> bool {
    cx.try_global::<Pending>()
        .is_some_and(|pending| pending.0.is_some())
}

pub(crate) struct Layer(Option<AnyElement>);

pub(crate) fn layer(child: impl IntoElement) -> Layer {
    Layer(Some(child.into_any_element()))
}

impl IntoElement for Layer {
    type Element = Self;
    fn into_element(self) -> Self {
        self
    }
}

impl Element for Layer {
    type RequestLayoutState = Vec<AnyElement>;
    type PrepaintState = ();

    fn id(&self) -> Option<gpui::ElementId> {
        None
    }
    fn source_location(&self) -> Option<&'static core::panic::Location<'static>> {
        None
    }

    fn request_layout(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        window: &mut Window,
        cx: &mut App,
    ) -> (LayoutId, Self::RequestLayoutState) {
        let child = self.0.take().unwrap();
        let pending = &mut cx.default_global::<Pending>().0;
        let style = || gpui::Style {
            position: gpui::Position::Absolute,
            ..Default::default()
        };
        if let Some(queue) = pending {
            queue.push_back(child);
            return (window.request_layout(style(), [], cx), Vec::new());
        }
        *pending = Some([child].into());
        let mut layers = Vec::new();
        let mut ids = Vec::new();
        // Layout and prepaint must use the same GPUI element ID stack.
        while let Some(mut child) = cx
            .default_global::<Pending>()
            .0
            .as_mut()
            .unwrap()
            .pop_front()
        {
            ids.push(child.request_layout(window, cx));
            layers.push(child);
        }
        cx.default_global::<Pending>().0 = None;
        (window.request_layout(style(), ids, cx), layers)
    }

    fn prepaint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        layers: &mut Self::RequestLayoutState,
        window: &mut Window,
        _: &mut App,
    ) {
        for (depth, child) in layers.drain(..).enumerate() {
            window.defer_draw(child, window.element_offset(), depth);
        }
    }

    fn paint(
        &mut self,
        _: Option<&GlobalElementId>,
        _: Option<&InspectorElementId>,
        _: Bounds<Pixels>,
        _: &mut Self::RequestLayoutState,
        _: &mut (),
        _: &mut Window,
        _: &mut App,
    ) {
    }
}
