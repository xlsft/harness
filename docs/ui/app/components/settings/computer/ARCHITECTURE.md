# Computer access settings

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/computer)

![The device owns permissions. A settings control can request a change and display its result.](architecture.svg)

[Frame](../../../../../../packages/ui/app/components/settings/computer/Frame.vue) loads device status and refreshes it on focus after a user visits operating system settings. [Device operations](../../../../../../packages/ui/app/stores/device.store.ts) provide status, permission requests and profile updates. The frame owns pending state and displays the resulting status.

[UiSettingsSelect](../../../../../../packages/ui/modules/ui/components/layout/settings-select/SettingsSelect.vue) renders profile and tier choices. Rows with both a selector and a removal action keep the compound layout. [Chrome](../../../../../../packages/ui/app/components/settings/computer/Chrome.vue) handles browser-specific access separately. Verify platform permission changes on a supported machine. The mock covers rendering only.
