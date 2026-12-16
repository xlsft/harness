# File tabs and previews

![File tabs and previews. Closing a preview releases its read and cached bytes. Each viewer owns its URL.](architecture.svg)

[UI architecture](../../../ARCHITECTURE.md) · [Panel host](../pane/ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/files)

The [workspace](../../../../../packages/ui/app/composables/files/useFileWorkspace.ts) shares a directory read across reveal, expansion and refresh. Session, folder, connection or ignored-file visibility changes retire old reads. Preview, pinning, selection and close fallback reuse a pending tab read. Later selections revalidate the ETag. A refresh after a write can supersede an older read.

[useFileWorkspace](../../../../../packages/ui/app/composables/files/useFileWorkspace.ts) owns the tree, refresh timing and session scope. [useFileTabs](../../../../../packages/ui/app/composables/files/useFileTabs.ts) owns one replaceable preview, pinned files, per-path source preferences and conditional reads. Closing or replacing a preview releases its cached content, ETag, error and pending request. An obsolete response cannot populate a reopened path. Pinning a background preview leaves selection and active reads untouched. The pane sends a path instead of mutating tab objects.

The [pane](../../../../../packages/ui/app/components/files/Pane.vue) keeps the file tree toggle in the panel actions and supplies settings through the [panel menu](../../../modules/ui/ARCHITECTURE.md#panel-header-actions). Changing a checkbox or tab size leaves the menu open. [File actions](../../../../../packages/ui/app/composables/files/useFileActions.ts) own a separate context menu anchored to the selected item.

## Local preview ownership

[FileViewer](../../../../../packages/ui/app/components/files/FileViewer.vue), [useSentFilePreview](../../../../../packages/ui/app/composables/files/useSentFilePreview.ts) and [ProseImg](../../../../../packages/ui/app/components/prose/ProseImg.vue) give [createFilePreview](../../../../../packages/ui/app/lib/files/preview.ts) the current watcher's cleanup callback. Replacing the file, displaying SVG source or disposing the viewer releases its object URL. Late reads cannot allocate another URL. [Sent files](../../../../../packages/ui/app/composables/files/useSentFiles.ts) pin the renderer MIME for PDF and SVG. Markdown shares bytes through the store but each mounted image owns its own URL. Remote and caller-supplied URLs stay untouched.

[Sent](../../../../../packages/ui/app/components/files/Sent.vue) keeps HTML in a scripts-only sandbox. Its preview controller binds every read to the session and file, decodes Markdown and prepares a separate HTML document per selection. Changing sessions releases the previous URL even when the same file object is selected. See [preview tests](../../../../../packages/ui/test/sentPreview.test.ts).
