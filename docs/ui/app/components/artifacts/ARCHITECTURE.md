# Artifact catalog, session pane and viewer

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/artifacts)

![Artifact preview and ownership. A new selection retires previous replies. Version reads keep acknowledged edits.](architecture.svg)

## Creating an artifact

[Preset](../../../../../packages/legacy/web/app/components/artifacts/Preset.vue) draws a tile from the [artifact definitions](../../../../../packages/legacy/web/app/lib/library/presets.ts). The illustration is decorative. The button carries the visible label and disabled state. Page accepts only available presets with a prompt and opens a new session with that draft. [Catalog tests](../../../../../packages/legacy/web/test/artifactsPage.test.ts) cover artwork, availability and the initial prompt.

## From list to viewer

[Page](../../../../../packages/legacy/web/app/components/artifacts/Page.vue) uses one item template for grid and list layouts. [useArtifactCatalog](../../../../../packages/legacy/web/app/composables/artifacts/useArtifactCatalog.ts) owns filters, route selection and thumbnails. [Pane](../../../../../packages/legacy/web/app/components/artifacts/Pane.vue) requests the current session's artifacts with the Mine filter. Each surface creates its own [useArtifactList](../../../../../packages/legacy/web/app/composables/artifacts/useArtifactList.ts) reader backed by the [library store](../../../../../packages/legacy/web/app/stores/library.store.ts).

A filter change replaces queued pages while the current capture finishes. Each catalog processes one capture at a time per connection. Tickets follow artifact ID and version. Late captures supply only thumbnails, preserving newer titles and visibility. A replacement connection starts its own queue immediately.

A refresh keeps existing rows until the latest request succeeds. Changing the connection or session resets the list and hides the empty message until the read settles. The request revision and connection version protect both the rows and the callbacks from stale responses. Disposal invalidates the last request.

| Event | Catalog | Session pane |
| --- | --- | --- |
| List accepted | Start preview capture one page at a time. An unavailable thumbnail leaves the icon in place. | Keep server order. Open a single item automatically only if nothing is selected. |
| Artifact selected | [useArtifactOpen](../../../../../packages/legacy/web/app/composables/navigation/useArtifactOpen.ts) chooses the session browser or the viewer route. | Replace the session list with the selected viewer. |
| Open full screen or Close | The standalone viewer has no host actions. | Both the list and viewer bind the current panel controls. The host handles expansion and closing. |
| Back | Remove the viewer ID from the query. | Clear the selection. |
| Changed or deleted | Refresh the list. Close the viewer after deletion. | Refresh the list. Clear selection before refreshing after deletion. |

## Viewer boundaries

[Viewer](../../../../../packages/legacy/web/app/components/artifacts/Viewer.vue) places navigation and the title editor in the title slot of [UiPanel](../../../../../packages/legacy/web/modules/ui/components/layout/panel/Panel.vue). Version, sharing, download and owner actions use the actions slot. The panel's `wrapActions` option allows this header to occupy extra rows in a narrow split. A failed rename keeps the draft and renders a notice above the same preview.

Rename, access and deletion responses belong to the selection that started them. Leaving that selection, reconnecting or unmounting retires its callbacks. Even a return to the same ID starts a new selection. Late responses cannot replace a newer draft, display an old error or dismiss the new viewer. The server can still finish the original operation.

[useArtifactViewer](../../../../../packages/legacy/web/app/composables/artifacts/useArtifactViewer.ts) serializes rename, visibility and deletion for one selection. Reads retire the previous text and PDF URL through [createFilePreview](../../../../../packages/legacy/web/app/lib/files/preview.ts). Accepted edits survive concurrent reads and a rename preserves later typing. Native saves retain the original artifact and version across navigation and check the connection before requesting bytes. Page previews run in a sandboxed frame. Markdown, plain text and images each have their own rendering path.

Run `pnpm exec vitest run test/artifactsPage.test.ts test/artifactsViewer.test.ts modules/ui/components/layout/panel/Panel.test.ts` from the UI package. Check wrapped owner actions and a long title in the [panel stories](../../../../../packages/legacy/web/modules/ui/components/layout/panel/Panel.stories.ts).

## Artifact requests

The [viewer](../../../../../packages/legacy/web/app/composables/artifacts/useArtifactViewer.ts) passes the artifact ID and selected version together. The [library store](../../../../../packages/legacy/web/app/stores/library.store.ts) resolves the generated ArtifactService on the active transport for reads and deletion. URL tickets still belong to the client that owns the isolated artifact origin.
