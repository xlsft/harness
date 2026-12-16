# Browser navigation and tabs

![Browser navigation and tabs. Changing tabs replaces the address draft. Disconnecting clears it.](architecture.svg)

[UI architecture](../../../ARCHITECTURE.md) · [Panel host](../pane/ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/browser)

[Browser state](../../../../../packages/ui/app/lib/browser/state.ts) describes tabs, viewport, input and live actions. Both the socket decoder and the session reducer use its conversions. The [browser API](../../../../../packages/ui/app/lib/browser/types.ts) describes opening and installing the browser and re-exports those state types for existing consumers.

[useSessionBrowser](../../../../../packages/ui/app/composables/browser/useSessionBrowser.ts) owns browser availability, installation and commands for the active session. [useBrowserStream](../../../../../packages/ui/app/composables/browser/useBrowserStream.ts) binds one connection to the surface and navigation. If the session is closed, it requests a resume and retries once. Replacing the stream removes its listeners, clears the surface and prevents a pending resume from reopening the old session.

[useBrowserNavigation](../../../../../packages/ui/app/composables/browser/useBrowserNavigation.ts) consumes tab snapshots and dispatches commands through the current socket. Same-tab updates preserve address edits. A tab switch replaces the draft with the new address. Disconnect clears it. The pane renders both history buttons from one list and copies the actual page URL. [Navigation tests](../../../../../packages/ui/test/sessionBrowser.test.ts) cover an agent switching tabs during editing.

See [socket ownership](../pane/ARCHITECTURE.md#streaming-connections) for ticket renewal, event dispatch and reconnects.

[useBrowserViewport](../../../../../packages/ui/app/composables/browser/useBrowserViewport.ts) owns stage measurement, device scale, preset changes and transforms between panel and page coordinates. Opening, fitting and changing displays share one calculation. A display change consumes any pending fit. Selecting a preset or disconnecting cancels the timer. Input and overlays follow the last painted CSS frame. [useBrowserSurface](../../../../../packages/ui/app/composables/browser/useBrowserSurface.ts) decodes frames and dispatches events. Presets expose aria-pressed.
