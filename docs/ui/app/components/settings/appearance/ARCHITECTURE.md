# Appearance and local choices

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/settings/appearance)

![A theme controls visual tokens. Screen reader mode and language keep independent owners.](architecture.svg)

[Frame](../../../../../../packages/legacy/web/app/components/settings/appearance/Frame.vue) owns picker and row refs and scrolls only its own selected previews. [UiSettingsSelect](../../../../../../packages/legacy/web/modules/ui/components/layout/settings-select/SettingsSelect.vue) accepts labels and options. It remains independent of the theme registry.

[useAppearance](../../../../../../packages/legacy/web/app/composables/settings/useAppearance.ts) validates stored choices, resolves the light or dark theme and writes tokens to the document. The [startup script](../../../../../../packages/legacy/web/nuxt.config.ts) can use cached values before Vue mounts. Verify theme switching, text size, code size and reloading in both modes.

[useAppearanceSettings](../../../../../../packages/legacy/web/app/composables/settings/useAppearanceSettings.ts) binds controls, imports VS Code files and applies locale changes. Code and terminal fonts share a UiInput row and commit on change. [resolveThemeFont](../../../../../../packages/legacy/web/app/themes/index.ts) supplies the same family list to previews, document tokens and startup cache. [Settings tests](../../../../../../packages/legacy/web/test/settings/appearance.test.ts) cover external updates and failed imports.
