# Domain stores

![Session store coordinates Connection store, Domain stores, Session subscription, Session lifecycle. After a log is replaced, queued events belonging to the old snapshot must be discarded.](architecture.svg)

[Nuxt registration](../../modules/stores/index.ts) discovers Pinia stores by the `.store.ts` suffix. Call a named operation from a feature. The store owns client selection. Generated messages and request types live in [gen](../gen).

| Lifetime | Owner | Invalidation |
| --- | --- | --- |
| Active transport | [Session store](session.store.ts) | Reconnect or teardown |
| Connection identity | [Connection store](connection.store.ts) | Every transport change, zero while disconnected |
| Issue workspace | [Issues store](issues.store.ts) | Workspace replacement clears lists, active board and selected card |
| Catalog operations | [Extensions store](extensions.store.ts) | The detail reader additionally tracks selection and directory |
| Account queries | [Users store](users.store.ts) | The settings page remounts the directory on server change |

## Adding a read

Use a stateless method when the caller owns the result. For example, [readConnections](users.store.ts) joins sessions and providers. The [expanded account](../composables/users/useUserConnections.ts) knows when that result expires. For data shared across navigation, retain the snapshot and its request identity in the store. [Card selection](../lib/issues/selection.ts) shows how to invalidate dependent reads together.

## Session events

[Subscription](../lib/session/subscription.ts) coordinates replay, pacing, the watchdog and unsubscribe for one session. [Lifecycle](../lib/session/lifecycle.ts) owns resources shared across subscriptions. Drain queued deltas before applying a barrier such as a permission prompt. A trimmed subscription may finish work for its own snapshot. Once the log is replaced, both arriving and queued events must leave the replacement untouched.

Run these tests from the UI package after changing connection lifetime.

```sh
pnpm exec vitest run test/sessionLifecycle.test.ts test/streamRecovery.test.ts test/issues.store.test.ts test/extensions.store.test.ts test/settings/userServer.test.ts
```
