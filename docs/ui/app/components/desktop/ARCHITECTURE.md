# Desktop sign-in

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/desktop)

![SignIn.vue coordinates Server selection, Desktop bridge, App startup. Replacing the login listener or sidecar endpoint must release the previous resources.](architecture.svg)

[SignIn](../../../../../packages/ui/app/components/desktop/SignIn.vue) restores the server address through [signInServer](../../../../../packages/ui/app/lib/account/recent.ts), reads machine configuration and consumes the one-time account switch request. The shell may enforce an address. An older shell can fall back to manual selection.

The form owns the pending state, verification code and login listener. It stops the previous listener before another attempt and on unmount. After login, [app startup](../../../../../packages/ui/app/app.vue) obtains the sidecar endpoint, connects the session store and starts [endpoint monitoring](../../../modules/platform/ARCHITECTURE.md).

Run `pnpm exec vitest run test/desktopSignIn.test.ts test/sidecarMonitor.test.ts` from the UI package. In the shell, check sign-in after switching accounts and recovery after a sidecar restart.

## Application lifetime

[useDesktopStartup](../../../../../packages/ui/app/composables/platform/useDesktopStartup.ts) returns early outside the native shell. A signed-out response displays the form. A signed-in response populates the account, obtains the endpoint and awaits the session connection before starting monitoring and deep links. Only one connection attempt may run at once.

Disposing the root stops [update checks](../../../../../packages/ui/app/composables/platform/useAppUpdate.ts) and the quit guard. A late guard registration immediately releases its handle. Check delayed registration, retry and unmount in `test/desktopStartup.test.ts`.

## External commands

The sign-in screen can reopen the current verification page without starting a new login. Its footer uses the same command for project links. See [external destinations](../app/ARCHITECTURE.md#external-destinations) for the host behavior.

## Device login

[useDesktopSignIn](../../../../../packages/ui/app/composables/account/useDesktopSignIn.ts) restores the server, reads machine policy and consumes one-time account switching requests. Only the active attempt may display a verification code or resume startup. Cancellation, failure, completion and disposal retire the listener. If the shell supplies the unsubscribe handle later, the retired attempt releases it immediately. [Sign-in tests](../../../../../packages/ui/test/desktopSignIn.test.ts) cover those orderings.
