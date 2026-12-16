# Environment editor

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/environment)

![A late reply cannot close a replacement draft or change the branches of another folder.](architecture.svg)

[Modal](../../../../../packages/legacy/web/app/components/environment/Modal.vue) owns the two screens and completion toast. [useEnvironmentForm](../../../../../packages/legacy/web/app/composables/environment/useEnvironmentForm.ts) binds each inspection to the open dialog, connection, session and working folder. Reopening starts a fresh read. Clearing the draft detaches outstanding branch requests.

The [folder picker](../../../../../packages/legacy/web/app/composables/platform/useFolderPicker.ts) returns a path to the editor. Each row owns its branch choices. Only editable fields enter the update snapshot. Validation selects the variables screen on invalid input. A save closes the modal only if the submitted snapshot is still current. [Modal tests](../../../../../packages/legacy/web/test/environmentModal.test.ts) cover replacement and concurrent edits.

[useEnvironmentForm](../../../../../packages/legacy/web/app/composables/environment/useEnvironmentForm.ts) merges discovered branches with each folder’s saved pin. An empty baseRef follows the current branch, while an explicit ref remains selectable even when discovery omits it.

## Agent operations

The [environment store](../../../../../packages/legacy/web/app/stores/environment.store.ts) calls the generated AgentService on the active transport. Loading a session environment uses the session's reopen-and-retry operation. Saving sends the editable fields of a complete replacement. Validation alone leaves the saved values unchanged. [Environment mapping](../../../../../packages/legacy/web/app/lib/environment/fields.ts) copies folder and variable fields into the form and converts structured EnvironmentErrors details into line errors. Other failures pass through unchanged.

Adding a directory and saving a draft return the updated environment and affected session IDs. Moving a session reopens it only if the original transport is still active and the agent returned the session. The [fixture](../../../../../packages/legacy/web/test/fixtures/workspace/environment.ts) registers these five procedures individually so the same AgentService router can serve other features. [Environment tests](../../../../../packages/legacy/web/test/environment.test.ts) exercise the store through this router. [Store tests](../../../../../packages/legacy/web/test/environment.store.test.ts) also cover connection replacement and incomplete move responses.
