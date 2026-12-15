# Diagnostics and releases

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/about)

![The desktop update check and the server release comparison have different owners.](architecture.svg)

[Frame](../../../../../../packages/ui/app/components/settings/about/Frame.vue) asks the app updater to check the desktop version and separately requests the latest server release tag. [Release helpers](../../../../../../packages/ui/app/lib/releases.ts) own version comparison and upgrade commands. An unavailable release feed leaves the comparison hidden.

[useAboutActions](../../../../../../packages/ui/app/composables/settings/useAboutActions.ts) reads diagnostics when requested. Only the report text goes to the clipboard. Only the log folder is passed to the desktop bridge. The two copy indicators expire independently. Disposal clears feedback timers. See [clipboard tests](../../../../../../packages/ui/test/settings/clipboard.test.ts).
