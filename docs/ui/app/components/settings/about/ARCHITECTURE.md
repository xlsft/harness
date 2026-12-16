# Diagnostics and releases

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/about)

![The desktop update check and the server release comparison have different owners.](architecture.svg)

[Frame](../../../../../../packages/ui/app/components/settings/about/Frame.vue) renders version facts and the available upgrade actions. [Release helpers](../../../../../../packages/ui/app/lib/releases.ts) own version comparison and upgrade commands. An unavailable release feed leaves the comparison hidden.

[useAboutActions](../../../../../../packages/ui/app/composables/settings/useAboutActions.ts) reads diagnostics when requested. Only the report text goes to the clipboard. Only the log folder is passed to the desktop bridge. The two copy indicators expire independently. Disposal clears feedback timers. See [clipboard tests](../../../../../../packages/ui/test/settings/clipboard.test.ts).

[useAboutVersions](../../../../../../packages/ui/app/composables/settings/useAboutVersions.ts) reuses the account host label and starts the desktop check, stable server release lookup and admin check independently. The release tag belongs to the mounted panel. Connection and role changes invalidate earlier admin checks. Upgrade commands appear only after a current check or the shell role fallback.
