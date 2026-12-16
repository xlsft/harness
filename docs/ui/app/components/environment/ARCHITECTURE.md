# Environment editor

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/environment)

![A late reply cannot close a replacement draft or change the branches of another folder.](architecture.svg)

[Modal](../../../../../packages/ui/app/components/environment/Modal.vue) owns the two screens and completion toast. [useEnvironmentForm](../../../../../packages/ui/app/composables/environment/useEnvironmentForm.ts) binds each inspection to the open dialog, connection, session and working folder. Reopening starts a fresh read. Clearing the draft detaches outstanding branch requests.

The [folder picker](../../../../../packages/ui/app/composables/platform/useFolderPicker.ts) returns a path to the editor. Each row owns its branch choices. Only editable fields enter the update snapshot. Validation selects the variables screen on invalid input. A save closes the modal only if the submitted snapshot is still current. [Modal tests](../../../../../packages/ui/test/environmentModal.test.ts) cover replacement and concurrent edits.

[useEnvironmentForm](../../../../../packages/ui/app/composables/environment/useEnvironmentForm.ts) merges discovered branches with each folder’s saved pin. An empty baseRef follows the current branch, while an explicit ref remains selectable even when discovery omits it.
