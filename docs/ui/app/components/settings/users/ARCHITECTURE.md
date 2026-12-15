# User directory

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/users)

![Connections.vue coordinates Read connections, Revoke access, Remove provider. Changing account or disabled status invalidates pending reads. A server switch remounts the directory.](architecture.svg)

[Settings](../../../../../../packages/ui/app/components/settings/Page.vue) checks access on the active connection and remounts [Frame](../../../../../../packages/ui/app/components/settings/users/Frame.vue) when the server changes. An account ID alone cannot distinguish records on different servers.

[Connections](../../../../../../packages/ui/app/components/settings/users/Connections.vue) renders the expanded account. [useUserConnections](../../../../../../packages/ui/app/composables/users/useUserConnections.ts) tracks the account ID and disabled flag. Both affect which sessions are valid. The [users store](../../../../../../packages/ui/app/stores/users.store.ts) supplies a combined read for sessions and providers.

A revocation refreshes sessions. Removing a provider refreshes providers. Keep the request revision check on both sides of follow-up reads. Switching accounts or disposing the scope invalidates outstanding results.

Run `pnpm exec vitest run test/settings/userConnections.test.ts test/settings/userServer.test.ts` from the UI package. Include a server switch to an account without directory access.

## Refresh the role directory

[Roles](../../../../../../packages/ui/app/components/settings/users/Roles.vue) serializes save and remove with [useFormSubmission](../../../../../../packages/ui/app/composables/forms/useFormSubmission.ts). After a mutation [useRoles](../../../../../../packages/ui/app/composables/users/useRoles.ts) asks the [access store](../../../../../../packages/ui/app/stores/access.store.ts) for one fresh read. The editor gets the server's exact rows or an error. Pickers reuse this read and retain built-in options if the directory is empty or unavailable. A response from before the mutation cannot replace its result. Run `pnpm exec vitest run test/access.store.test.ts test/settings/roleEditor.test.ts`.
