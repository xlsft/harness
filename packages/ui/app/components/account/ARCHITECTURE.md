# Account switching

![Menu.vue coordinates Recent accounts, signInServer, Desktop logout. Managed configuration takes priority over the server selected in the menu.](architecture.svg)

[Menu](Menu.vue) owns the switch action. It records the destination and a one-time login request before invoking desktop logout. [Recent accounts](../../lib/account/recent.ts) owns the browser keys, URL fallback and recent identity list. Entries include the server, name and email. Keep credentials in the platform authentication flow.

[Desktop sign-in](../desktop/SignIn.vue) consumes the request after resolving machine configuration. A managed server has priority. Storage failure leaves the manual sign-in path available.

Run `pnpm exec vitest run test/account.recent.test.ts test/desktopSignIn.test.ts` from the UI package. Include unavailable storage, bare host names and a second visit after the request was consumed.
