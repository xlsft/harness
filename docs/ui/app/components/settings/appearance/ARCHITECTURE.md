# Appearance and local choices

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/appearance)

![A theme controls visual tokens. Screen reader mode and language keep independent owners.](architecture.svg)

[Frame](../../../../../../packages/ui/app/components/settings/appearance/Frame.vue) owns presentation and converts string choices into font and size settings. [UiSettingsSelect](../../../../../../packages/ui/modules/ui/components/layout/settings-select/SettingsSelect.vue) accepts labels and options. It remains independent of the theme registry.

[useAppearance](../../../../../../packages/ui/app/composables/settings/useAppearance.ts) validates stored choices, resolves the light or dark theme and writes tokens to the document. The [startup script](../../../../../../packages/ui/nuxt.config.ts) can use cached values before Vue mounts. Verify theme switching, text size, code size and reloading in both modes.
