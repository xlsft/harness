# User directory

![Connections.vue coordinates Read connections, Revoke access, Remove provider. Changing account or disabled status invalidates pending reads. A server switch remounts the directory.](architecture.svg)

[Settings](../Page.vue) checks access on the active connection and remounts [Frame](Frame.vue) when the server changes. An account ID alone cannot distinguish records on different servers.

[Connections](Connections.vue) renders the expanded account. [useUserConnections](../../../composables/users/useUserConnections.ts) tracks the account ID and disabled flag. Both affect which sessions are valid. The [users store](../../../stores/users.store.ts) supplies a combined read for sessions and providers.

A revocation refreshes sessions. Removing a provider refreshes providers. Keep the request revision check on both sides of follow-up reads. Switching accounts or disposing the scope invalidates outstanding results.

Run `pnpm exec vitest run test/settings/userConnections.test.ts test/settings/userServer.test.ts` from the UI package. Include a server switch to an account without directory access.
