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
