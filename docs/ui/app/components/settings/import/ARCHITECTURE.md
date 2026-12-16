# Import previews

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/settings/import)

![Import folder and preview lifetime. Returning to the same path cannot revive an earlier scan or native dialog.](architecture.svg)

[Folder](../../../../../../packages/legacy/web/app/components/settings/import/Folder.vue) delegates typed paths, recent folders and native choices to [useImportFolder](../../../../../../packages/legacy/web/app/composables/forms/useImportFolder.ts). Project and Source share [useFolderPicker](../../../../../../packages/legacy/web/app/composables/platform/useFolderPicker.ts). Only one native choice can be pending. Editing the path, scanning, changing connections or closing the form retires it. A picker error leaves manual entry available. The parent owns the trimmed target. A computer-wide source uses an absent path.

[useImportScan](../../../../../../packages/legacy/web/app/composables/forms/useImportScan.ts) tracks a revision for the target and connection version. Changing either clears the preview, error and report synchronously. Returning to the same folder cannot revive an earlier request.

| Consumer | Write path |
| --- | --- |
| [Catalog](../../../../../../packages/legacy/web/app/components/settings/import/Frame.vue) | Read the available sources for each connection. A late response cannot replace the new catalog. Refreshing the list leaves any open editor mounted. |
| [Project](../../../../../../packages/legacy/web/app/components/settings/import/Project.vue) | Submit the scanned path and replacement choice. Refresh that same path only while the original request is current. |
| [Source](../../../../../../packages/legacy/web/app/components/settings/import/Source.vue) | Derive the default selection from the preview. Start the selected items with explicit secret and overwrite choices. The shared run owns progress and cancellation. |

Keep read-only scans separate from writes. Invalidating a preview prevents stale UI updates. It does not roll back an import already accepted by the client.

Run `pnpm exec vitest run test/settings/importFolder.test.ts` from the UI package. Check typing a different path during a write, then switching connections during a scan.

## Choose what to import

[Header](../../../../../../packages/legacy/web/app/components/settings/import/Header.vue) returns to the source list. Source and Claude disable Back while streaming. Project keeps Back available during a folder scan or write.

[Selection](../../../../../../packages/legacy/web/app/components/settings/import/Selection.vue) shows Select all or Clear. Source computes eligibility within one section, including existing items only when overwrite is enabled. Claude selects visible projects with new sessions and preserves selections outside the filter. The form creates a fresh selection for each attempt. Each screen supplies its selection rules and summary to [Actions](../../../../../../packages/legacy/web/app/components/settings/import/Actions.vue). The controls emit a start intent and never construct a request.

## Overwrite and secret choices

[UiSettingsToggle](../../../../../../packages/legacy/web/modules/ui/components/layout/settings-toggle/SettingsToggle.vue) binds the replacement choice on all three screens. Only Source and Claude offer [Include secrets](../../../../../../packages/legacy/web/app/components/settings/import/Actions.vue). Its description uses the warning color while enabled. Each screen describes where its values go and controls availability.

| Screen | When the switch appears | When the user can change it |
| --- | --- | --- |
| Source | The scan reports an item with secrets. | A selected item has secrets. |
| Claude | The preview is open. | Settings or MCP servers are selected. |

The source builds its own request from the two independent choices. Exercise the actual switches with `pnpm exec vitest run test/settings/importOptions.test.ts test/settings/importFolder.test.ts`.

## Run and retry

[useImportRun](../../../../../../packages/legacy/web/app/composables/forms/useImportRun.ts) serializes starts, reduces progress events and cancels the handle on disposal. [Run](../../../../../../packages/legacy/web/app/components/settings/import/Run.vue) presents progress, failure, retry and results. Source shows the full itemized report. [Claude](../../../../../../packages/legacy/web/app/components/settings/import/Claude.vue) shows errors and queued uploads and asks the session store to refresh even after cancellation or partial completion. Each screen builds its own request. Exercise the run independently in `test/settings/importRun.test.ts`.

The Claude Code and generic source adapters build separate requests. Both pass a cancellable RPC to [the stream reader](../../../../../../packages/legacy/web/app/lib/import/stream.ts), which preserves progress order, optional items and the final report. Claude sends project paths or session IDs separately from the selected sections and reports queued uploads. Source imports retain IDs, trust flags and unknown section names. Project imports treat unsupported statuses as skipped. Verify with [stream tests](../../../../../../packages/legacy/web/test/importStream.test.ts) and [project tests](../../../../../../packages/legacy/web/test/projectImport.test.ts).

[useRecentFolders](../../../../../../packages/legacy/web/app/composables/environment/useRecentFolders.ts) limits suggestions to the current connection and picker lifetime. Import keeps its list while a preview hides it. The session menu requests suggestions only during local reassignment. Both pickers share pending environment reads and allow manual selection if history is unavailable.

[useImportForm](../../../../../../packages/legacy/web/app/composables/forms/useImportForm.ts) coordinates preview, submission and retry for Claude and Source. Computer previews refresh on reconnect while idle. Folder imports require explicit selection. Retry restores the initial selection and disables both options before scanning. Claude starts empty. Source picks new items except sessions from each accepted preview. The submit button and the run guard share the same readiness check. [useImportRun](../../../../../../packages/legacy/web/app/composables/forms/useImportRun.ts) sends cancellation once and ignores progress from completed runs. Claude refreshes sessions only on the originating connection. See [run tests](../../../../../../packages/legacy/web/test/settings/importRun.test.ts).

[Run](../../../../../../packages/legacy/web/app/components/settings/import/Run.vue) renders scan, failure, empty, progress and report states for both sources. Its default slot displays source-specific choices while idle. [SettingsCheckSwitch](../../../../../../packages/legacy/web/app/components/settings/CheckSwitch.vue) supplies a label and optional description while preserving custom slots. Section, project and item toggles share one immutable selection operation.
