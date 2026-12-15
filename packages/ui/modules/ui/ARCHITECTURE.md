# Shared UI kit

![Feature view coordinates UiPanel, UiActivityPanel, Form primitives. Shared controls handle interaction. The feature owns permissions, requests and mutations.](architecture.svg)

[Nuxt registration](index.ts) prefixes each filename with `Ui` and ignores its directory in the public name. A component can move to a better category without renaming its callers. Filenames therefore need to be unique across the kit.

## Choosing an owner

Use a primitive for an interaction that can be demonstrated with example data in isolation. Keep feature policy, generated messages, authorization and client operations in the application. For instance, [Panel](components/layout/panel/Panel.vue) receives host controls and exposes slots. [ActivityPanel](components/data/activity-panel/ActivityPanel.vue) composes a panel with row selection and stop actions. The feature knows which records are running and what stopping one means.

Reuse [form controls](components/form) for field interaction and [layout components](components/layout) for alignment. A provider row that knows about OAuth and borrowed credentials belongs in [connection settings](../../app/components/settings/connections/ARCHITECTURE.md).

## Extending the kit

1. Check the closest primitive and its stories. Add a slot for content supplied by the caller or a variant for a shared presentation choice.
2. Keep public types in [types.ts](types.ts). Place the implementation, stories and interaction tests together under the category and kebab-case name.
3. Run `pnpm exec vitest run test/uiArchitecture.test.ts modules/ui` and `pnpm storybook:build` from the UI package. Exercise keyboard focus, narrow layouts and long labels in both themes.

The [application guide](../../README.md#where-to-change-the-ui) walks through registering panels and connecting their actions.
