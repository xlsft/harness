# Knowledge documents

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/knowledge)

![Changing servers retires pending document reads and closes the editor.](architecture.svg)

The [page](../../../../../packages/legacy/web/app/components/knowledge/Page.vue) delegates navigation, breadcrumbs and search to [useKnowledgeBrowser](../../../../../packages/legacy/web/app/composables/knowledge/useKnowledgeBrowser.ts). The browser keeps the current directory when a user navigates during a source refresh. If the selected source disappears, it opens the replacement at its root. Documents and pagination update together. Connection changes and disposal retire outstanding responses, errors and searches. [Browser tests](../../../../../packages/legacy/web/test/knowledgeBrowser.test.ts) cover these transitions. It selects the new document scope from the writable internal source. Other sources default to personal visibility. A connected provider supplies its own read-only document and link.

[useKnowledgeEditor](../../../../../packages/legacy/web/app/composables/knowledge/useKnowledgeEditor.ts) owns the draft, deletion confirmation and submission lock. It reads source data through the [library store](../../../../../packages/legacy/web/app/stores/library.store.ts). A document response can open only the selection that requested it. A local file belongs to a specific draft. Selecting a second file invalidates the first result even if the slower file finishes last.

Creation sends visibility and the source filename. Updates send title and content. Removing an existing document requires a second activation. A successful write refreshes source counts on the same connection. It closes only the original draft. Closing the page or switching connections retires pending editor actions.

[Editor tests](../../../../../packages/legacy/web/test/knowledgeEditor.test.ts) cover file order, invalid text, replacement drafts, connection changes, read-only sources and deletion confirmation.

## External commands

The editor supplies the selected tracker URL only when the source document has one. See [external destinations](../app/ARCHITECTURE.md#external-destinations) for the host behavior.

[useKnowledgeBrowser](../../../../../packages/legacy/web/app/composables/knowledge/useKnowledgeBrowser.ts) owns breadcrumbs and writable sources. Refreshing sources retires pending searches and reruns the active query, including after creation or deletion. Directory, search and editor errors have separate lifetimes. [useKnowledgeEditor](../../../../../packages/legacy/web/app/composables/knowledge/useKnowledgeEditor.ts) retires the write lock on connection change so a prior server cannot block a new draft.

## Knowledge requests

The [browser](../../../../../packages/legacy/web/app/composables/knowledge/useKnowledgeBrowser.ts) retains the generated directory and search responses. The [library store](../../../../../packages/legacy/web/app/stores/library.store.ts) binds LocalTrackerService to read sources across local and server accounts. The [editor](../../../../../packages/legacy/web/app/composables/knowledge/useKnowledgeEditor.ts) reads through that same service and deletes writable documents through KnowledgeService.
