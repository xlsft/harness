# Platform adapters

[UI architecture](../../ARCHITECTURE.md) · [Source directory](../../../../packages/ui/modules/platform)

![app.vue coordinates desktop.ts, web.ts and endpoint.ts, ide.ts. Host operations live in adapters. Vue scopes own their listeners, timers and cancellation.](architecture.svg)

[App startup](../../../../packages/ui/app/app.vue) selects the host. Keep host APIs, addresses and browser side effects here. Let a composable own the Vue scope that starts and stops an operation.

| Environment | Entry | Responsibility |
| --- | --- | --- |
| Desktop | [desktop.ts](../../../../packages/ui/modules/platform/desktop.ts) | Shell authentication, agent endpoint, native dialogs and app actions |
| Browser | [web.ts](../../../../packages/ui/modules/platform/web.ts) and [endpoint.ts](../../../../packages/ui/modules/platform/endpoint.ts) | Cookie session, sign-out, client endpoint selection and navigation |
| Editor | [ide.ts](../../../../packages/ui/modules/platform/ide.ts) | Detect the injected host and communicate with the editor |

The browser console can work with a server session before a client is connected. [useWebConsole](../../../../packages/ui/app/composables/platform/useWebConsole.ts) aborts the session read when the console closes. Keep server identity distinct from the draft client URL and token.

A desktop connection starts [useSidecarMonitor](../../../../packages/ui/app/composables/platform/useSidecarMonitor.ts) with its resolved URL. One probe can be in flight. A new endpoint or scope disposal cancels that probe. A failed request and a store disconnect share a single reload. An aborted request must never restart the shell.

Run `pnpm exec vitest run test/webConsole.test.ts test/sidecarMonitor.test.ts test/desktopSignIn.test.ts` from the UI package. Check editor integration with `pnpm build --ui` from the VS Code package. A native smoke test also needs a running desktop shell.

## Clipboard access

[useCopyText](../../../../packages/ui/app/composables/platform/useCopyText.ts) performs the browser write and reports failures without echoing the content. Callers that show an inline confirmation use `useCopyFeedback` from the same module. Each control owns a timer. A new attempt clears its previous indicator and only the latest result can restore it. Vue disposes the timer with the control. [Code blocks](../../../../packages/ui/app/components/prose/ProsePre.vue) show success for 1.2 seconds. Commands and diagnostics in [About](../../../../packages/ui/app/composables/settings/useAboutActions.ts) each use 1.5 seconds. See [copy tests](../../../../packages/ui/test/proseCopy.test.ts).
