# Computer access settings

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/computer)

![Device access and permission checks. One focus refresh follows a successful write. Failed writes keep their notice.](architecture.svg)

[Frame](../../../../../../packages/ui/app/components/settings/computer/Frame.vue) renders device status, permission rows and tier choices. [useComputerSettings](../../../../../../packages/ui/app/composables/settings/useComputerSettings.ts) loads status on mount and refreshes it on focus after a user visits system settings. It handles desktop links and file reveal, builds custom profile patches and excludes configured apps from the picker. [Device operations](../../../../../../packages/ui/app/stores/device.store.ts) provide status, permission requests and profile updates.

[UiSettingsSelect](../../../../../../packages/ui/modules/ui/components/layout/settings-select/SettingsSelect.vue) renders profile and tier choices. Rows with both a selector and a removal action keep the compound layout. [Chrome](../../../../../../packages/ui/app/components/settings/computer/Chrome.vue) handles browser-specific access separately. Verify platform permission changes on a supported machine. The mock covers rendering only.

The composable uses a submission lock for device writes and a shared settings action for feedback. Only the latest status request can replace the displayed profile. Focus events during a write schedule one refresh on success. A failed write keeps its error visible. See [computer settings tests](../../../../../../packages/ui/test/settings/computer.test.ts).

Category and application tiers share UiSettingsSelect. An application row places Remove in the actions slot. [useComputerSettings](../../../../../../packages/ui/app/composables/settings/useComputerSettings.ts) shares one outstanding app lookup across focus checks. Until it arrives, the editor uses the saved profile name and preserves it when changing the tier. Installed app names take precedence.
