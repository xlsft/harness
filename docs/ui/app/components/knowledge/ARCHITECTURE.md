# Knowledge documents

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/knowledge)

![Changing servers retires pending document reads and closes the editor.](architecture.svg)

The [page](../../../../../packages/ui/app/components/knowledge/Page.vue) owns navigation, breadcrumbs and search. It selects the new document scope from the writable internal source. Other sources default to personal visibility. A connected provider supplies its own read-only document and link.

[useKnowledgeEditor](../../../../../packages/ui/app/composables/knowledge/useKnowledgeEditor.ts) owns the draft, deletion confirmation and submission lock. It reads source data through the [library store](../../../../../packages/ui/app/stores/library.store.ts). A document response can open only the selection that requested it. A local file belongs to a specific draft. Selecting a second file invalidates the first result even if the slower file finishes last.

Creation sends visibility and the source filename. Updates send title and content. Removing an existing document requires a second activation. A successful write refreshes source counts on the same connection. It closes only the original draft. Closing the page or switching connections retires pending editor actions.

[Editor tests](../../../../../packages/ui/test/knowledgeEditor.test.ts) cover file order, invalid text, replacement drafts, connection changes, read-only sources and deletion confirmation.
