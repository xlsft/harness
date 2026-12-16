# File tabs and previews

![File tabs and previews. Closing a preview releases its read and cached bytes. Each viewer owns its URL.](architecture.svg)

[UI architecture](../../../ARCHITECTURE.md) · [Panel host](../pane/ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/files)

[useFileReads](../../../../../packages/legacy/web/app/composables/files/useFileReads.ts) shares outstanding reads by path through [createSharedRead](../../../../../packages/legacy/web/app/lib/sharedRead.ts). Directory listings and file tabs use separate maps. Expansion, reveal and refresh join a directory read. Changing ignored-file visibility retires only listings. A session, folder or connection change retires both sets of requests.

Preview, pinning, selection and close fallback reuse a pending tab read. Later selections revalidate the ETag. A refresh can supersede an older read. Only the current request may update the content, report an error or clear the pending indicator. The [workspace tests](../../../../../packages/legacy/web/test/fileWorkspace.test.ts) cover overlapping reads and both invalidation scopes.

[useFileWorkspace](../../../../../packages/legacy/web/app/composables/files/useFileWorkspace.ts) owns the tree, refresh timing and session scope. [useFileTabs](../../../../../packages/legacy/web/app/composables/files/useFileTabs.ts) owns one replaceable preview, pinned files, per-path source preferences and conditional reads. Closing or replacing a preview releases its cached content, ETag, error and pending request. An obsolete response cannot populate a reopened path. Pinning a background preview leaves selection and active reads untouched. The pane sends a path instead of mutating tab objects.

The [pane](../../../../../packages/legacy/web/app/components/files/Pane.vue) keeps the file tree toggle in the panel actions and supplies settings through the [panel menu](../../../modules/ui/ARCHITECTURE.md#panel-header-actions). Changing a checkbox or tab size leaves the menu open. [File actions](../../../../../packages/legacy/web/app/composables/files/useFileActions.ts) own a separate context menu anchored to the selected item.

## Local preview ownership

[FileViewer](../../../../../packages/legacy/web/app/components/files/FileViewer.vue), [useSentFilePreview](../../../../../packages/legacy/web/app/composables/files/useSentFilePreview.ts) and [ProseImg](../../../../../packages/legacy/web/app/components/prose/ProseImg.vue) give [createFilePreview](../../../../../packages/legacy/web/app/lib/files/preview.ts) the current watcher's cleanup callback. Replacing the file, displaying SVG source or disposing the viewer releases its object URL. Late reads cannot allocate another URL. [Sent files](../../../../../packages/legacy/web/app/composables/files/useSentFiles.ts) pin the renderer MIME for PDF and SVG. Markdown shares bytes through the store but each mounted image owns its own URL. Remote and caller-supplied URLs stay untouched.

[Sent](../../../../../packages/legacy/web/app/components/files/Sent.vue) keeps HTML in a scripts-only sandbox. Its preview controller binds every read to the session and file, decodes Markdown and prepares a separate HTML document per selection. Changing sessions releases the previous URL even when the same file object is selected. See [preview tests](../../../../../packages/legacy/web/test/sentPreview.test.ts).
