# Platform adapters

[UI architecture](../../ARCHITECTURE.md) · [Source directory](../../../../packages/legacy/web/modules/platform)

![app.vue coordinates desktop.ts, web.ts and endpoint.ts, ide.ts. Host operations live in adapters. Vue scopes own their listeners, timers and cancellation.](architecture.svg)

[App startup](../../../../packages/legacy/web/app/app.vue) selects the host. Keep host APIs, addresses and browser side effects here. Let a composable own the Vue scope that starts and stops an operation.

| Environment | Entry | Responsibility |
| --- | --- | --- |
| Desktop | [desktop.ts](../../../../packages/legacy/web/modules/platform/desktop.ts) | Shell authentication, agent endpoint, native dialogs and app actions |
| Browser | [web.ts](../../../../packages/legacy/web/modules/platform/web.ts) and [endpoint.ts](../../../../packages/legacy/web/modules/platform/endpoint.ts) | Cookie session, sign-out, client endpoint selection and navigation |
| Editor | [ide.ts](../../../../packages/legacy/web/modules/platform/ide.ts) | Detect the injected host and communicate with the editor |

The browser console can work with a server session before a client is connected. [useWebConsole](../../../../packages/legacy/web/app/composables/platform/useWebConsole.ts) aborts the session read when the console closes. Keep server identity distinct from the draft client URL and token.

A desktop connection starts [useSidecarMonitor](../../../../packages/legacy/web/app/composables/platform/useSidecarMonitor.ts) with its resolved URL. One probe can be in flight. A new endpoint or scope disposal cancels that probe. A failed request and a store disconnect share a single reload. An aborted request must never restart the shell.

Run `pnpm exec vitest run test/webConsole.test.ts test/sidecarMonitor.test.ts test/desktopSignIn.test.ts` from the UI package. Check editor integration with `pnpm build --ui` from the VS Code package. A native smoke test also needs a running desktop shell.

## Clipboard access

[useCopyText](../../../../packages/legacy/web/app/composables/platform/useCopyText.ts) performs the browser write and reports failures without echoing the content. Callers that show an inline confirmation use `useCopyFeedback` from the same module. Each control owns a timer. A new attempt clears its previous indicator and only the latest result can restore it. Vue disposes the timer with the control. [Code blocks](../../../../packages/legacy/web/app/components/prose/ProsePre.vue) show success for 1.2 seconds. Commands and diagnostics in [About](../../../../packages/legacy/web/app/composables/settings/useAboutActions.ts) each use 1.5 seconds. See [copy tests](../../../../packages/legacy/web/test/proseCopy.test.ts).

## Browser downloads

[Download helpers](../../../../packages/legacy/web/modules/platform/download.ts) own temporary anchors and object URLs. A click starts a download. Delayed revocation gives the browser time to consume the bytes, and each download releases its own URL even if another starts. The audit, usage and user reports keep their UTF-8 CSV content type and filename. [File saving](../../../../packages/legacy/web/app/lib/download.ts) still chooses between browser download and the desktop save dialog, where cancellation avoids reading bytes. Verify both paths in [download tests](../../../../packages/legacy/web/test/download.test.ts).

## Operation identity

[Identity](../../../../packages/legacy/web/modules/platform/identity.ts) provides IDs for message delivery, inline commands, notification presence and frame instances. Shell and outbox actions receive the allocator from the session store. Independent frame owners import it directly. Hosts without randomUUID use a timestamp and a per-page counter. This fallback distinguishes operations within one page and cannot serve as an authentication credential. See [identity tests](../../../../packages/legacy/web/test/platformIdentity.test.ts).

## External navigation

[AppExternalLink](../../../../packages/legacy/web/modules/platform/components/AppExternalLink.vue) is registered by [Nuxt](../../../../packages/legacy/web/nuxt.config.ts) at the host boundary. Its default anchor delegates browser modifiers to the browser. Desktop activation opens the system browser. Button mode delegates to the platform on both hosts and lets the caller supply its contents and presentation. [Component tests](../../../../packages/legacy/web/test/appExternalLink.test.ts) check both modes. [Browser tests](../../../../packages/legacy/web/test/platformLinks.test.ts) cover destination validation and tab isolation.

## Folder dialogs

[useFolderPicker](../../../../packages/legacy/web/app/composables/platform/useFolderPicker.ts) gives each caller one active native dialog. A path change, cancellation or disposal invalidates the dialog before it can update the draft. Only current errors propagate. A desktop cancellation never opens a fallback. Other hosts open the in-app browser for session creation and mentions, or the manual path form for extensions. The caller decides how to apply a path.

The [desktop login adapter](../../../../packages/legacy/web/modules/platform/desktop.ts) subscribes before invoking login so it can deliver early events. A rejected command releases the listener in the adapter. Once accepted, cleanup belongs to the active sign-in attempt. [Listener tests](../../../../packages/legacy/web/test/platformLogin.test.ts) cover the ownership transfer.

## Feature views

A feature view names the user action. Its composable owns the current selection, pending work and cleanup. The adapter performs the host operation. For example, an audit export snapshots the selected filters before it calls the enterprise store. Only the export action passes the returned CSV to the download adapter.

The [feature import rule](../../../../packages/legacy/web/scripts/feature-imports.mjs) checks direct imports, re-exports and literal dynamic imports from component directories. It resolves relative paths and Nuxt aliases. Keep runtime adapter imports in composables, stores or application startup. [Boundary tests](../../../../packages/legacy/web/test/featureImports.test.ts) exercise both host access and sibling imports.
