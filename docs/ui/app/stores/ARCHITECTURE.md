# Domain stores

[UI architecture](../../ARCHITECTURE.md) · [Source directory](../../../../packages/ui/app/stores)

![The session store composes connection, stream and history operations. Its lifetime bounds polling and recovery.](architecture.svg)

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

## Connection startup

[Connection actions](../../../../packages/ui/app/lib/session/connection.ts) select the client for the [application entry point](../../../../packages/ui/app/app.vue). The browser console calls `connectWeb` to enable server access without starting an agent session. Desktop, IDE and browsers with an endpoint call `connect`. Standalone startup calls `init` with the configured transport.

1. Attach the original client's SSH API to the SSH store. Restoring a tunnel can replace the session transport while host management stays local.
2. Bind [object tickets](../../../../packages/ui/app/lib/session/objects.ts) to the selected client. Read identity, versions, model defaults, permission policy and the model catalog.
3. Await the first session list before publishing `ready`. A failed initialization records an error. Only a successful load starts device settings, ACP discovery and client-side refreshes.
4. [The lifecycle](../../../../packages/ui/app/lib/session/lifecycle.ts) owns the focus listener for model refresh, the four-second session poll and the thirty-second policy poll. Disposing the store removes all three.

Each awaited startup step checks that the store still owns the selected client. A replaced client cannot publish a late result or launch background work.

[Object reads](../../../../packages/ui/app/lib/session/objects.ts) share a pending ticket request for the selected client. Switching transports or disposing the store clears its URL binding. A late ticket or download cannot populate the replacement client. Verify concurrent readers, retry and cleanup with `test/objects.test.ts` and `test/session.connection.test.ts`.

## Session events

[Subscription](../../../../packages/ui/app/lib/session/subscription.ts) coordinates replay, pacing, the watchdog and unsubscribe for one session. [Lifecycle](../../../../packages/ui/app/lib/session/lifecycle.ts) owns resources shared across subscriptions. Drain queued deltas before applying a barrier such as a permission prompt. A trimmed subscription may finish work for its own snapshot. Once the log is replaced, both arriving and queued events must leave the replacement untouched.

### Trace a recovery

1. Opening a session makes it current. [Stream actions](../../../../packages/ui/app/lib/session/streams.ts) drop idle background subscriptions and reserve space before opening or retrying at the four-stream limit. The session list continues to cover trimmed entries.
2. A subscription registers its cancellation callback before calling the transport. A synchronous log replacement can therefore stop the first handle as soon as it arrives. A completed snapshot leaves no active handle.
3. [Replay](../../../../packages/ui/app/lib/session/replay.ts) compares the log identity before trusting a cursor. A changed log requires a fresh snapshot. For the same log the next subscription starts after the last reduced sequence.
4. Control frames arm a 35-second silence watchdog. A local busy stream that disagrees with a continuously idle listing for six seconds can restart sooner. A broken stream retries with backoff from one to fifteen seconds while the session remains selected or busy.
5. A missing local session can resume once through [history](../../../../packages/ui/app/lib/session/history.ts). Concurrent readers of the same session share the reopen within that window. Remote errors follow their own connection state.

Run these tests from the UI package after changing connection lifetime.

```sh
pnpm exec vitest run test/session.connection.test.ts test/sessionLifecycle.test.ts test/session.history.test.ts test/session.streams.test.ts test/streamRecovery.test.ts test/issues.store.test.ts test/extensions.store.test.ts test/settings/userServer.test.ts
```

## Concurrent reads

[The session lifecycle](../../../../packages/ui/app/lib/session/lifecycle.ts) orders successful snapshots separately for the session list, model catalog, ACP agents and permission policy. A slow poll may still update its resource after a later failure. It cannot overwrite a newer success, cross a transport replacement or publish after disposal. Check both completion orders in `test/sessionLifecycle.test.ts` and `test/session.options.test.ts`.

## Session composition

The Pinia store coordinates connection changes, subscriptions and session identity. The action groups below share that instance. Consumers call the store directly.

| Operation | Owner | Result observed by the UI |
| --- | --- | --- |
| Send, deliver now, remove or edit a queued message | [Outbox](../../../../packages/ui/app/lib/session/outbox.ts) | Pending deliveries are identified by session and UUID. A queue edit can also publish text and files for the composer. |
| Choose model, agent mode, effort or permissions | [Options](../../../../packages/ui/app/lib/session/options.ts) | The model catalog and session settings drive pickers. An agent with a pending model probe schedules a cached refresh through the store lifecycle. |
| Answer a permission, question or plan request | [Request actions](../../../../packages/ui/app/lib/session/requests.ts) | A [transcript card](../../../../packages/ui/app/components/transcript/request) submits the session and request IDs. The [reducer](../../../../packages/ui/app/lib/session/reducer.ts) clears a matching pending ID when its resolution event arrives. |
| File and MCP suggestions, context compaction and shell execution | [Composer commands](../../../../packages/ui/app/lib/session/commands.ts) | Compaction runs once per session at a time. Code blocks register the command ID before dispatch so a fast stream event cannot duplicate the shell card. [Inline history](../../../../packages/ui/app/lib/session/inlineShells.ts) remembers the latest 200 IDs across reloads. |
| Keep or restart a session stream | [Stream actions](../../../../packages/ui/app/lib/session/streams.ts) | Retain the selected session and busy streams within the connection budget. Retry a broken stream only while needed. A persistent idle listing for a busy local stream triggers a restart after the last reduced sequence. |
| Archive, delete or reopen | [History](../../../../packages/ui/app/lib/session/history.ts) | Archive follows all listed descendants. Delete first detaches direct children. File, search and terminal readers share one resume per session through [the lifecycle](../../../../packages/ui/app/lib/session/lifecycle.ts), then retry each closed-session read once. |
| Receive the authoritative history | [Subscription](../../../../packages/ui/app/lib/session/subscription.ts) | Incoming events can arrive before the delivery promise resolves. Keep delivery bookkeeping separate from reducing the stream. |

Run `pnpm exec vitest run test/delivery.test.ts test/session.options.test.ts test/session.commands.test.ts test/session.requests.test.ts test/question.test.ts`. For a new operation, check which instance owns its state, how a late response is identified and what a second caller can observe.

## Where responsibility still crosses modules

| Situation | Current boundary | What to verify before moving it |
| --- | --- | --- |
| Create or fork | The Pinia store creates a snapshot, inserts it first and selects it. History resumes an existing ID without reordering the list. | Preserve the fork's optional draft and checkpoint. Check selection and order for both paths. |
| Refresh a session list | The store owns ordering and unread transitions. Streams reconcile active sessions. The reducer owns events. | List metadata must never replace the state of an active stream. Test the last busy session becoming idle in the background. |
| Interrupt a turn | The store settles an idle answer or schedules recovery. The lifecycle owns the timer. Streams perform the restart. | A pending approval, question or review can explain a busy state. Keep the existing exclusions and session identity check. |
| Change device preferences | The session store owns the shared snapshot. The device store also supports an independent settings read. The [appearance binding](../../../../packages/ui/app/composables/settings/useDeviceSettings.ts) synchronizes the theme. | Preserve the initial browser preference when the server has no theme. Check concurrent edits, settings events and connection replacement. |
| Refresh the model catalog | [Options](../../../../packages/ui/app/lib/session/options.ts) is the only writer after initialization of the empty state. The device store and startup request a catalog-only read. Focus refreshes can reconcile the current model. | Race a settings refresh against startup and focus. Only the newest successful snapshot may win. |
