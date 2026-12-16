# Browser console

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/web)

![Console.vue coordinates useWebConsole, Client draft, App startup. A server identity can exist before the browser connects to a local client.](architecture.svg)

[Console](../../../../../packages/legacy/web/app/components/web/Console.vue) renders two independent concerns. The user can have a server session and still need a client endpoint for local work.

[useWebConsole](../../../../../packages/legacy/web/app/composables/platform/useWebConsole.ts) checks the cookie session on mount. It connects the server origin and loads access only for a live response. Closing the page aborts the check. The client form keeps its own URL and token draft.

Keep browser requests, command formatting and redirects in the [web adapter](../../../../../packages/legacy/web/modules/platform/web.ts). [App startup](../../../../../packages/legacy/web/app/app.vue) retries a remembered client on load and forgets it after a failed connection so the user can correct the address.

Run `pnpm exec vitest run test/webConsole.test.ts` from the UI package. Exercise the signed-out, server-only and failed-client paths.
