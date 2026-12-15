# Account switching

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/account)

![useAccountSwitcher coordinates recent accounts, signInServer and desktop logout. Managed configuration takes priority over the server selected in the menu.](architecture.svg)

[Menu](../../../../../packages/ui/app/components/account/Menu.vue) owns the server input and two-step confirmation. It shares [useAccountSession](../../../../../packages/ui/app/composables/account/useAccountSession.ts) with [Profile](../../../../../packages/ui/app/components/settings/account/Profile.vue) for the current host label and desktop sign-out. Both reload the window only after logout succeeds.

## Switching servers

The menu binds `useAccountSwitcher` to its open state. On desktop it remembers the signed-in identity and reads the machine policy each time the menu opens. A response from an earlier opening cannot override the latest policy. The web menu can open the current server without loading device history.

A switch records the normalized destination and a one-time login request before invoking the shared logout action. A second submission cannot replace the destination while logout is pending. A failed switch leaves the form open for retry. See the [pending decision](../../../inactive-actions.md) about the saved target after failure.

 [Recent accounts](../../../../../packages/ui/app/lib/account/recent.ts) owns the browser keys, URL fallback and recent identity list. Entries include the server, name and email. Keep credentials in the platform authentication flow.

[Desktop sign-in](../../../../../packages/ui/app/components/desktop/SignIn.vue) consumes the request after resolving machine configuration. A managed server has priority. Storage failure leaves the manual sign-in path available.

Run `pnpm exec vitest run test/account.session.test.ts test/account.recent.test.ts test/desktopSignIn.test.ts` from the UI package. Include unavailable storage, bare host names and a second visit after the request was consumed.

## Password changes

[Profile](../../../../../packages/ui/app/components/settings/account/Profile.vue) mounts [Password](../../../../../packages/ui/app/components/settings/account/Password.vue) for a local account and keys it by user ID. The form owns its three fields, revocation choice, validation and submission lock. A refusal leaves the draft for correction. Success clears the draft and requests a device refresh from Profile. Leaving the form suppresses late notifications. Run `pnpm exec vitest run test/settings/accountPassword.test.ts`.
