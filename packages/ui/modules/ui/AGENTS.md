# Shared UI

Follow the parent UI rules. Keep this module usable without a session, router, store, RPC client or platform bridge. Consumers pass data, labels and actions through typed props, slots and models. Localize built-in copy through the shared locale service.

- Group controls by responsibility (element, form, layout, navigation, feedback, overlay, data or brand). Give each primitive a kebab-case directory containing its implementation, stories and interaction tests, e.g. `components/element/icon-button/IconButton.vue`. Keep Storybook categories aligned with these directories. The filename is unique across the kit. Nuxt adds the `Ui` prefix. Reserve `U` for upstream Nuxt UI.
- Extend a primitive with a variant, slot or theme token when several screens need the same behavior. Keep feature-specific compositions in the app.
- Use semantic controls, visible keyboard focus, accessible names and theme tokens. Keep the focus inside overlays and return it to the trigger on close. Check both themes, narrow widths and long translations.
- Keep visual helpers in `utils`. Regenerate the icon catalog with the design script. Never edit generated paths by hand.
- Cover interaction changes with component tests. For Storybook, colocate stories with each primitive, cover the upstream Usage and Examples that apply, and record version gaps. Use shared placeholders for missing kit components.
