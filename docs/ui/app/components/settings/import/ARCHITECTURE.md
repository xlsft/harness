# Import previews

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/import)

![Folder.vue coordinates useImportScan, Project.vue, Source.vue. Changing the target invalidates the preview, including a return to the original path.](architecture.svg)

[Folder](../../../../../../packages/ui/app/components/settings/import/Folder.vue) accepts typed paths, recent folders and a desktop picker. It updates the model before requesting a scan. The parent owns the trimmed target. A computer-wide source uses an absent path.

[useImportScan](../../../../../../packages/ui/app/composables/forms/useImportScan.ts) tracks a revision for the target and connection version. Changing either clears the preview, error and report synchronously. Returning to the same folder cannot revive an earlier request.

| Consumer | Write path |
| --- | --- |
| [Project](../../../../../../packages/ui/app/components/settings/import/Project.vue) | Submit the scanned path and replacement choice. Refresh that same path only while the original request is current. |
| [Source](../../../../../../packages/ui/app/components/settings/import/Source.vue) | Derive the default selection from the preview. Start the selected items with explicit secret and overwrite choices. The shared run owns progress and cancellation. |

Keep read-only scans separate from writes. Invalidating a preview prevents stale UI updates. It does not roll back an import already accepted by the client.

Run `pnpm exec vitest run test/settings/importFolder.test.ts` from the UI package. Check typing a different path during a write, then switching connections during a scan.

## Run and retry

[useImportRun](../../../../../../packages/ui/app/composables/forms/useImportRun.ts) serializes starts, reduces progress events and cancels the handle on disposal. [Run](../../../../../../packages/ui/app/components/settings/import/Run.vue) presents progress, failure, retry and results. Source shows the full itemized report. [Claude](../../../../../../packages/ui/app/components/settings/import/Claude.vue) shows errors and queued uploads and asks the session store to refresh even after cancellation or partial completion. Each screen builds its own request. Exercise the run independently in `test/settings/importRun.test.ts`.
