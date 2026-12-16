# Browser navigation and tabs

![Browser navigation and tabs. Changing tabs replaces the address draft. Disconnecting clears it.](architecture.svg)

[UI architecture](../../../ARCHITECTURE.md) · [Panel host](../pane/ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/browser)

[Browser state](../../../../../packages/legacy/web/app/lib/browser/state.ts) describes tabs, viewport, input and live actions. Both the socket decoder and the session reducer use its conversions. The [browser API](../../../../../packages/legacy/web/app/lib/browser/types.ts) describes opening and installing the browser and re-exports those state types for existing consumers.

[useSessionBrowser](../../../../../packages/legacy/web/app/composables/browser/useSessionBrowser.ts) owns browser availability, installation and commands for the active session. [useBrowserStream](../../../../../packages/legacy/web/app/composables/browser/useBrowserStream.ts) binds one connection to the surface and navigation. If the session is closed, it requests a resume and retries once. Replacing the stream removes its listeners, clears the surface and prevents a pending resume from reopening the old session.

[useBrowserNavigation](../../../../../packages/legacy/web/app/composables/browser/useBrowserNavigation.ts) consumes tab snapshots and dispatches commands through the current socket. Same-tab updates preserve address edits. A tab switch replaces the draft with the new address. Disconnect clears it. The pane renders both history buttons from one list and copies the actual page URL. [Navigation tests](../../../../../packages/legacy/web/test/sessionBrowser.test.ts) cover an agent switching tabs during editing.

See [socket ownership](../pane/ARCHITECTURE.md#streaming-connections) for ticket renewal, event dispatch and reconnects.

[useBrowserViewport](../../../../../packages/legacy/web/app/composables/browser/useBrowserViewport.ts) owns stage measurement, device scale, preset changes and transforms between panel and page coordinates. Opening, fitting and changing displays share one calculation. A display change consumes any pending fit. Selecting a preset or disconnecting cancels the timer. Input and overlays follow the last painted CSS frame. [useBrowserSurface](../../../../../packages/legacy/web/app/composables/browser/useBrowserSurface.ts) decodes frames and dispatches events. Presets expose aria-pressed.

## Browser commands and streams

The [browser store](../../../../../packages/legacy/web/app/stores/browser.store.ts) resolves generated AgentService and RealBrowserService methods for every command. The [site prompt](../../../../../packages/legacy/web/app/components/transcript/request/Site.vue) uses the generated decision enum. [Chrome preferences](../../../../../packages/legacy/web/app/composables/settings/useChromeSettings.ts) read the same service and replace the site list from the revocation result.

The [connection adapter](../../../../../packages/legacy/web/app/lib/browser/connect.ts) owns only operations that outlive a request. A browser installation retains its cancellation signal and progress reader. Opening a session pins the websocket to the authenticated client and requests a fresh ticket for each reconnect. Opening a URL without a live surface calls the generated openBrowser method directly.

[Preview polling](../../../../../packages/legacy/web/app/composables/browser/usePreviewServers.ts) retains serverId, the generated status enum and the full precision of startedAtMs. [Preview tests](../../../../../packages/legacy/web/test/previewServers.test.ts) cover stale lists, filter changes and concurrent stops.
