# Domain stores

[UI architecture](../../ARCHITECTURE.md) · [Source directory](../../../../packages/ui/app/stores)

![Session store coordinates Connection store, Domain stores, Session subscription, Session lifecycle. After a log is replaced, queued events belonging to the old snapshot must be discarded.](architecture.svg)

[Nuxt registration](../../../../packages/ui/modules/stores/index.ts) discovers Pinia stores by the `.store.ts` suffix. Call a named operation from a feature. The store owns client selection. Generated messages and request types live in [gen](../../../../packages/ui/app/gen).

| Lifetime | Owner | Invalidation |
| --- | --- | --- |
| Active transport | [Session store](../../../../packages/ui/app/stores/session.store.ts) | Reconnect or teardown |
| Local SSH client | [SSH store](../../../../packages/ui/app/stores/ssh.store.ts) | Replace when the original client changes. [Host operations](../components/ssh/ARCHITECTURE.md) stay local across a tunnel switch. |
| Connection identity | [Connection store](../../../../packages/ui/app/stores/connection.store.ts) | Every transport change, zero while disconnected |
| Issue workspace | [Issues store](../../../../packages/ui/app/stores/issues.store.ts) | Workspace replacement clears lists, active board and selected card |
| Catalog operations | [Extensions store](../../../../packages/ui/app/stores/extensions.store.ts) | The detail reader additionally tracks selection and directory |
| Account queries | [Users store](../../../../packages/ui/app/stores/users.store.ts) | The settings page remounts the directory on server change |

## Adding a read

Use a stateless method when the caller owns the result. For example, [readConnections](../../../../packages/ui/app/stores/users.store.ts) joins sessions and providers. The [expanded account](../../../../packages/ui/app/composables/users/useUserConnections.ts) knows when that result expires. For data shared across navigation, retain the snapshot and its request identity in the store. [Card selection](../../../../packages/ui/app/lib/issues/selection.ts) shows how to invalidate dependent reads together.

## Session events

[Subscription](../../../../packages/ui/app/lib/session/subscription.ts) coordinates replay, pacing, the watchdog and unsubscribe for one session. [Lifecycle](../../../../packages/ui/app/lib/session/lifecycle.ts) owns resources shared across subscriptions. Drain queued deltas before applying a barrier such as a permission prompt. A trimmed subscription may finish work for its own snapshot. Once the log is replaced, both arriving and queued events must leave the replacement untouched.

Run these tests from the UI package after changing connection lifetime.

```sh
pnpm exec vitest run test/sessionLifecycle.test.ts test/streamRecovery.test.ts test/issues.store.test.ts test/extensions.store.test.ts test/settings/userServer.test.ts
```
