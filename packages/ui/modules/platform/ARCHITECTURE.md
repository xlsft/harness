# Platform adapters

![app.vue coordinates desktop.ts, web.ts and endpoint.ts, ide.ts. Host operations live in adapters. Vue scopes own their listeners, timers and cancellation.](architecture.svg)

[App startup](../../app/app.vue) selects the host. Keep host APIs, addresses and browser side effects here. Let a composable own the Vue scope that starts and stops an operation.

| Environment | Entry | Responsibility |
| --- | --- | --- |
| Desktop | [desktop.ts](desktop.ts) | Shell authentication, agent endpoint, native dialogs and app actions |
| Browser | [web.ts](web.ts) and [endpoint.ts](endpoint.ts) | Cookie session, sign-out, client endpoint selection and navigation |
| Editor | [ide.ts](ide.ts) | Detect the injected host and communicate with the editor |

The browser console can work with a server session before a client is connected. [useWebConsole](../../app/composables/platform/useWebConsole.ts) aborts the session read when the console closes. Keep server identity distinct from the draft client URL and token.

A desktop connection starts [useSidecarMonitor](../../app/composables/platform/useSidecarMonitor.ts) with its resolved URL. One probe can be in flight. A new endpoint or scope disposal cancels that probe. A failed request and a store disconnect share a single reload. An aborted request must never restart the shell.

Run `pnpm exec vitest run test/webConsole.test.ts test/sidecarMonitor.test.ts test/desktopSignIn.test.ts` from the UI package. Check editor integration with `pnpm build --ui` from the VS Code package. A native smoke test also needs a running desktop shell.
