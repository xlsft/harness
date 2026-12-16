# Shared UI kit

[UI architecture](../../ARCHITECTURE.md) · [Source directory](../../../../packages/legacy/web/modules/ui)

![Panels, tabs, activity rows, empty states and forms are independent of domain stores.](architecture.svg)

[Nuxt registration](../../../../packages/legacy/web/modules/ui/index.ts) prefixes each filename with `Ui` and ignores its directory in the public name. A component can move to a better category without renaming its callers. Filenames therefore need to be unique across the kit.

## Choosing an owner

Use a primitive for an interaction that can be demonstrated with example data in isolation. Keep feature policy, generated messages, authorization and client operations in the application. For instance, [Panel](../../../../packages/legacy/web/modules/ui/components/layout/panel/Panel.vue) receives host controls and exposes slots. [ActivityPanel](../../../../packages/legacy/web/modules/ui/components/data/activity-panel/ActivityPanel.vue) composes a panel with row selection and stop actions. The feature knows which records are running and what stopping one means.

Reuse [form controls](../../../../packages/legacy/web/modules/ui/components/form) for field interaction and [layout components](../../../../packages/legacy/web/modules/ui/components/layout) for alignment. A provider row that knows about OAuth and borrowed credentials belongs in [connection settings](../../app/components/settings/connections/ARCHITECTURE.md).

[Browser address](../../../../packages/legacy/web/app/components/browser/Pane.vue) and [client sign-in](../../../../packages/legacy/web/app/components/web/Console.vue) use the regular [UiInput](../../../../packages/legacy/web/modules/ui/components/form/input/Input.vue). The kit draws the icon and focus border and forwards native attributes and events to the input. Browser navigation owns address editing and Enter. Client sign-in owns the required address and password fields. Check both with `pnpm exec vitest run test/browserPane.test.ts test/webConsole.test.ts`.

[UiSettingsToggle](../../../../packages/legacy/web/modules/ui/components/layout/settings-toggle/SettingsToggle.vue) pairs a [settings row](../../../../packages/legacy/web/modules/ui/components/layout/settings-row/SettingsRow.vue) with a boolean [switch](../../../../packages/legacy/web/modules/ui/components/form/toggle/Toggle.vue). Pass a model, label and optional disabled state. Use `toggle-label` when the visible label needs context, and the `description` slot for formatted help. The caller controls persistence and access. See the [policy editor](../../app/components/settings/policy/ARCHITECTURE.md) and [interactive examples](../../../../packages/legacy/web/modules/ui/components/layout/settings-toggle/SettingsToggle.stories.ts).

## Extending the kit

1. Check the closest primitive and its stories. Add a slot for content supplied by the caller or a variant for a shared presentation choice.
2. Keep public types in [types.ts](../../../../packages/legacy/web/modules/ui/types.ts). Place the implementation, stories and interaction tests together under the category and kebab-case name.
3. Run `pnpm exec vitest run test/uiArchitecture.test.ts modules/ui` and `pnpm storybook:build` from the UI package. Exercise keyboard focus, narrow layouts and long labels in both themes.

The [application guide](../../../../packages/legacy/web/README.md#where-to-change-the-ui) walks through registering panels and connecting their actions.

## Shared workspaces and multiline fields

Workspace tabs accept one close per fresh Delete press. Keyboard composition leaves tab selection and close actions alone. [Interaction tests](../../../../packages/legacy/web/modules/ui/components/navigation/tabs/Tabs.test.ts) exercise keyboard focus and repeated input.

[UiTabs](../../../../packages/legacy/web/modules/ui/components/navigation/tabs/Tabs.vue) renders the label, preview emphasis, count and optional status from `UiTab`. Browser, file, side chat and terminal panes translate their own state into these fields. Use the leading slot for a feature icon. Keep selection, closing and resource cleanup in the pane. Preserve the default tab body when only the icon changes so truncation and status remain consistent.

[UiTextarea](../../../../packages/legacy/web/modules/ui/components/form/textarea/Textarea.vue) binds a string model and forwards attributes to its native control. The code variant uses a minimum height. Plain text uses native rows and the small size reduces vertical padding. For a save-on-change field, pass the current model value and handle the native change event. See the [issue form](../../app/components/issues/ARCHITECTURE.md). Policy and identity forms own parsing, validation and persistence. Exercise both controls with the adjacent stories and tests.

## Panel header actions

[UiPanel](../../../../packages/legacy/web/modules/ui/components/layout/panel/Panel.vue) puts refresh before custom actions, then expand and close. The action group keeps its width as the title truncates. On narrow tabbed panes the tab list moves below the controls. A refresh emits a single event without passing the DOM click into the feature. Changing availability leaves the panel body mounted.

- Files disables refresh on a remote session. Changes omits it remotely and marks the button busy during a local read.
- Simulator disables refresh while pending or unavailable. Plugin reloads its document. Visual replaces its frame nonce to replay the current document.
- Keep feature toggles in the actions slot. For a settings menu, pass `menuLabel` and put commands in the `menu` slot. The trigger follows feature actions and precedes expand and close. [Browser](../../../../packages/legacy/web/app/components/browser/Pane.vue) and [Terminal](../../../../packages/legacy/web/app/components/terminal/Pane.vue) bind `v-model:menu-open` so each pane decides which commands close its menu. Try the [SettingsMenu story](../../../../packages/legacy/web/modules/ui/components/layout/panel/Panel.stories.ts) to compare a persistent checkbox and a closing command.

## Panel body states

[UiEmpty](../../../../packages/legacy/web/modules/ui/components/feedback/empty/Empty.vue) with `variant="panel"` centers content and keeps it scrollable when a split shrinks. Leave the tone unset for a heading with details. Use `tone="muted"` for a short explanation such as a remote browser, a missing visual or a simulator awaiting boot. Use `tone="error"` for a failure that should be announced.

[Terminal](../../../../packages/legacy/web/app/components/terminal/Pane.vue) and [Plugin](../../../../packages/legacy/web/app/components/plugin/Pane.vue) supply their own recovery buttons in the default slot. The alert contains only the failure text. Keep the conditions, button labels and recovery operations in the pane. Verify a short split in the PanelError story and device transitions in `test/simulatorPane.test.ts`.

## Numeric drafts

Use `UiInput type="number"` for a text draft with native numeric validation. The input forwards `min`, `max`, `step` and native change events. Its model stays a string, including the empty string and `"0"`. The owner converts draft units and resolves server defaults at submission. The Numeric story and [input tests](../../../../packages/legacy/web/modules/ui/components/form/input/Input.test.ts) exercise this contract.

## Expandable rows

[UiDisclosureRow](../../../../packages/legacy/web/modules/ui/components/layout/disclosure-row/DisclosureRow.vue) keeps the toggle, indicator and expanded details together. Render plain summary content in the named slot and interactive controls in the details slot. A native button exposes the expanded state. Closing the row unmounts the details. The parent owns selection and decides when to reset a draft. See the [directory consumers](../../app/components/settings/users/ARCHITECTURE.md) and [interactive examples](../../../../packages/legacy/web/modules/ui/components/layout/disclosure-row/DisclosureRow.stories.ts).

## Settings with one choice

[UiSettingsSelect](../../../../packages/legacy/web/modules/ui/components/layout/settings-select/SettingsSelect.vue) pairs a setting with one string-valued selector. The row supplies its accessible name unless a more specific select label is required. Use the compact width for short options such as permission tiers. The parent owns conversion, persistence, and the disabled state. Keep [UiSettingsRow](../../../../packages/legacy/web/modules/ui/components/layout/settings-row/SettingsRow.vue) for compound controls with previews, extra inputs or actions. See [examples](../../../../packages/legacy/web/modules/ui/components/layout/settings-select/SettingsSelect.stories.ts).

## Flexible headers and pickers

[UiPanel](../../../../packages/legacy/web/modules/ui/components/layout/panel/Panel.vue) keeps actions on one line by default. Set `wrapActions` for variable groups such as artifact versions and access controls. The title and actions can then take separate rows.

[UiPicker](../../../../packages/legacy/web/modules/ui/components/overlay/picker/Picker.vue) owns the trigger and popover. The composer and side chat supply the accessible label, selected value and choices. Use the compact trigger for narrow panels and the custom layout for controls with their own semantics, such as effort sliders.

## Keyboard navigation

[resolveListIndex](../../../../packages/legacy/web/modules/ui/utils/navigation.ts) maps arrows, Home and End to an index in the available rows. Each caller decides which keys it accepts and whether to move focus. [UiMenu](../../../../packages/legacy/web/modules/ui/components/overlay/menu/Menu.vue) skips disabled commands and leaves horizontal arrows alone. [UiOption](../../../../packages/legacy/web/modules/ui/components/form/option/Option.vue) also handles horizontal arrows and selects the focused row for radio groups. See [composer and search keyboard selection](../../app/components/composer/ARCHITECTURE.md#keyboard-selection) for editors that keep focus in a text field.

## Ordered levels

[UiLevelSlider](../../../../packages/legacy/web/modules/ui/components/form/level-slider/LevelSlider.vue) renders a discrete sequence of IDs and labels. A native range owns pointer capture, touch and keyboard input. The component translates numeric positions into IDs in the supplied order, announces a recommended choice and hides the track when the sequence is empty. The [interaction tests](../../../../packages/legacy/web/modules/ui/components/form/level-slider/LevelSlider.test.ts) cover ordering, the accessible value and initial load. Model and agent policy stays with the caller.

## Provider marks

[UiMonogram](../../../../packages/legacy/web/modules/ui/components/brand/monogram/Monogram.vue) renders a decorative tile for settings and [scheduled work](../../../../packages/legacy/web/app/components/scheduled/Page.vue). It looks up exact keys in the [bundled SVG table](../../../../packages/legacy/web/modules/ui/utils/providerLogos.ts). Single-color logos inherit the theme through a mask and colored logos retain their palette. Unknown keys fall back to the supplied icon or two characters. The tile never requests external images. The original [application export](../../../../packages/legacy/web/app/utils/providerLogos.ts) keeps the path used by client contracts.

[UiModal](../../../../packages/legacy/web/modules/ui/components/overlay/modal/Modal.vue) supports fullscreen previews with a full-viewport focus scope and a dark backdrop. Preview controls own navigation and editing shortcuts. The modal owns focus containment, focus restoration and unhandled Escape.

[UiField](../../../../packages/legacy/web/modules/ui/components/form/field/Field.vue) pairs a visible caption with UiInput or UiTextarea. Use compact mode when the row provides context. The control keeps its accessible name. Account creation and identity settings own native constraints, drafts and submission behavior.
