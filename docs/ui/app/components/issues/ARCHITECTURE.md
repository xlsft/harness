# Issue workspace

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/issues)

![Issues store coordinates Board reads, createCardSelection, Folder queries. A connection change clears workspace data even when the next server uses the same IDs.](architecture.svg)

[The store](../../../../../packages/ui/app/stores/issues.store.ts) owns board navigation, filters and lists. [Card selection](../../../../../packages/ui/app/lib/issues/selection.ts) owns the detail snapshot and its related reads. Opening a card can load data from both a server and the current device. Keep the same selection identity through those reads.

[Detail](../../../../../packages/ui/app/components/issues/Detail.vue) submits an edit and refreshes the selected card. Before asking the store to reload, verify the view is still mounted, the workspace connection is current and the card still matches. Reloading an earlier ID selects it again.

## Folder bindings

[ProjectForm](../../../../../packages/ui/app/components/issues/ProjectForm.vue) edits the project's direct binding. [useFolderProjects](../../../../../packages/ui/app/composables/issues/useFolderProjects.ts) loads the sidebar's own list and links together. It clears both on a connection change and ignores superseded reads. [resolveFolderLink](../../../../../packages/ui/app/lib/issues/folder.ts) matches a whole path or the longest matching parent. Both the menu and badge use that choice.

Run `pnpm exec vitest run test/issues.store.test.ts test/issues.detail.test.ts test/folderProjects.test.ts` from the UI package. Include switching cards mid-save and switching servers mid-read.
