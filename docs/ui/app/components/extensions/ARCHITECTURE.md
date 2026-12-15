# Extension details

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/extensions)

![useExtensionDetail coordinates Local skill, Discovery listing, Ready connector. Only the current selection can publish results, errors or a completed loading state.](architecture.svg)

[Detail](../../../../../packages/ui/app/components/extensions/Detail.vue) displays the selected catalog item and owns user actions. [useExtensionDetail](../../../../../packages/ui/app/composables/extensions/useExtensionDetail.ts) owns the inspection, loading state and errors. Its identity includes the item, working directory and connection version. Any of these can invalidate the previous request.

| Selection | Source |
| --- | --- |
| Local skill with a command | Read the skill by name, path and working folder |
| Discovery listing | Resolve preview contents and load external details when an external ID exists |
| Ready connector | Inspect its server in the working folder |

Add a new read through the [extensions store](../../../../../packages/ui/app/stores/extensions.store.ts). Apply the watcher's active check to success, failure and cleanup so a previous selection cannot clear a newer loading indicator. Derive display metadata in [useExtensionFacts](../../../../../packages/ui/app/composables/extensions/useExtensionFacts.ts).

Run `pnpm exec vitest run test/extensions.detail.test.ts test/extensions.store.test.ts` from the UI package.

## Commands shared by two views

[YoursPlugins](../../../../../packages/ui/app/components/extensions/YoursPlugins.vue) and [Detail](../../../../../packages/ui/app/components/extensions/Detail.vue) bind [usePluginActions](../../../../../packages/ui/app/composables/extensions/usePluginActions.ts) to their working directory and action runner. The runner owns pending state, feedback and catalog invalidation. Approval sends the selected content hash. Revocation clears it.

After a change in the sheet the action refreshes the plugin pane, reads the list again and selects the matching ID if it still exists. Removal closes the sheet through the supplied callback. A catalog action needs no sheet instance. Exercise both callers in `test/extensions.detail.test.ts`.

## Project and installation folders

[Folder actions](../../../../../packages/ui/app/composables/extensions/useExtensionFolder.ts) separate two paths. Selecting a project changes the catalog's working directory and triggers its existing reload watcher. Desktop cancellation retains the current path. Other hosts open the manual entry form. Revealing an installation uses the row's own folder and leaves the project untouched. The skill and plugin menus and the skill detail sheet share the same command, available only on desktop with a known path. Test both host branches in `test/extensions.folders.test.ts`.
