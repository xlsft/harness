# Domain stores

[UI architecture](../../ARCHITECTURE.md) · [Source directory](../../../../packages/legacy/web/app/stores)

![Session creation, list changes, turn recovery, device preferences and streams share a store lifecycle.](architecture.svg)

[Nuxt registration](../../../../packages/legacy/web/modules/stores/index.ts) discovers Pinia stores by the `.store.ts` suffix. Call a named operation from a feature. The store owns client selection. Generated messages and request types live in [gen](../../../../packages/legacy/web/app/gen).

| Lifetime | Owner | Invalidation |
| --- | --- | --- |
| Active transport | [Session store](../../../../packages/legacy/web/app/stores/session.store.ts) | Reconnect or teardown |
| Local SSH client | [SSH store](../../../../packages/legacy/web/app/stores/ssh.store.ts) | Replace when the original client changes. [Host operations](../components/ssh/ARCHITECTURE.md) stay local across a tunnel switch. |
| Connection identity | [Connection state](../../../../packages/legacy/web/app/lib/session/connection.ts) | Each transport change synchronously updates the version exposed by the [connection store](../../../../packages/legacy/web/app/stores/connection.store.ts). Zero means disconnected. |
| Issue workspace | [Issues store](../../../../packages/legacy/web/app/stores/issues.store.ts) | Workspace replacement clears lists, active board and selected card |
| Catalog operations | [Extensions store](../../../../packages/legacy/web/app/stores/extensions.store.ts) | The detail reader additionally tracks selection and directory |
| Account queries | [Users store](../../../../packages/legacy/web/app/stores/users.store.ts) | The settings page remounts the directory on server change |

## Add a service operation

Run `buf generate` after editing a service. [Buf](../../../../buf.gen.yaml) emits the service descriptor and request types. The [RPC module](../../../../packages/legacy/web/modules/rpc/runtime/client.ts) materializes every unary and streaming method from that descriptor. It shares a client only within the same transport and service. Each store resolves its transport at action time so credentials and endpoints follow a reconnect.

For example, [environment](../../../../packages/legacy/web/app/stores/environment.store.ts) requests `client().rpc(AgentService).listBranches({ cwd })`. The component still calls the store by intent. No new procedure registry or feature connect file is required. Vitest registers its folder fixtures on an in-memory Connect router. Both transports expose the same generated service. [Tests](../../../../packages/legacy/web/test/environment.store.test.ts) exercise both paths and replace the connection between reads.

[Legacy command generation](../../../../packages/legacy/web/scripts/protoc-gen-commands.mjs) preserves existing positional arguments by protobuf field number. Its list is limited to compatibility. New operations take generated object requests directly. Use generated messages directly as in the [account store](../../../../packages/legacy/web/app/stores/account.store.ts). Use the generated request initializer for a draft. Keep display labels near the control and preserve protobuf presence, enums and integer precision. Existing MessageFields projections are migration work.

## Adding a read

Use a stateless method when the caller owns the result. For example, [readConnections](../../../../packages/legacy/web/app/stores/users.store.ts) joins sessions and providers. The [expanded account](../../../../packages/legacy/web/app/composables/users/useUserConnections.ts) knows when that result expires. For data shared across navigation, retain the snapshot and its request identity in the store. [Card selection](../../../../packages/legacy/web/app/lib/issues/selection.ts) shows how to invalidate dependent reads together.

## Connection startup

[Connection actions](../../../../packages/legacy/web/app/lib/session/connection.ts) select the client for the [application entry point](../../../../packages/legacy/web/app/app.vue). The browser console calls `connectWeb` to enable server access without starting an agent session. Desktop, IDE and browsers with an endpoint call `connect`. Standalone startup calls `init` with the configured client URL. Browsers without an endpoint enter the web console. Only tests inject [scripted sessions](../../../../packages/legacy/web/test/fixtures/transport.ts).

1. Attach the original client's SSH API to the SSH store. Restoring a tunnel can replace the session transport while host management stays local.
2. Bind [object tickets](../../../../packages/legacy/web/app/lib/session/objects.ts) to the selected client. Use one Initialize response for identity, versions, defaults, permissions and the model catalog. The [Connect adapter](../../../../packages/legacy/web/modules/rpc/runtime/connect.ts) maps that response, including legacy model IDs. A later catalog refresh requests a new snapshot.
3. Await the first session list before publishing `ready`. A failed initialization records an error. Only a successful load starts device settings, ACP discovery and client-side refreshes.
4. [The lifecycle](../../../../packages/legacy/web/app/lib/session/lifecycle.ts) owns the focus listener for model refresh, the four-second session poll and the thirty-second policy poll. Disposing the store removes all three.

Each awaited startup step checks that the store still owns the selected client. A replaced client cannot publish a late result or launch background work.

[Object reads](../../../../packages/legacy/web/app/lib/session/objects.ts) share a pending ticket request for the selected client. Switching transports or disposing the store clears its URL binding. A late ticket or download cannot populate the replacement client. Verify concurrent readers, retry and cleanup with `test/objects.test.ts` and `test/session.connection.test.ts`.

## Session events

[Subscription](../../../../packages/legacy/web/app/lib/session/subscription.ts) coordinates replay, pacing, the watchdog and unsubscribe for one session. [Lifecycle](../../../../packages/legacy/web/app/lib/session/lifecycle.ts) owns resources shared across subscriptions. Drain queued deltas before applying a barrier such as a permission prompt. A trimmed subscription may finish work for its own snapshot. Once the log is replaced, both arriving and queued events must leave the replacement untouched.

### Turn completion and recovery

The [reducer](../../../../packages/legacy/web/app/lib/session/reducer.ts) clears pending request IDs, cancels unresolved question and access cards and ends assistant streaming through the same cleanup path for replay and live updates. A durable turn finish records its summary and usage once before cleanup. An interrupted parent can leave a subagent running. When the client confirms a missing turn end, recovery interrupts all unfinished tools without adding a summary, charging usage or advancing the event cursor. The [turn cleanup tests](../../../../packages/legacy/web/test/reducer.test.ts) compare these outcomes and repeat the same durable event.

### Trace a recovery

1. Opening a session makes it current. [Stream actions](../../../../packages/legacy/web/app/lib/session/streams.ts) drop idle background subscriptions and reserve space before opening or retrying at the four-stream limit. The session list continues to cover trimmed entries.
2. A subscription registers its cancellation callback before calling the transport. A synchronous log replacement can therefore stop the first handle as soon as it arrives. A completed snapshot leaves no active handle.
3. [Replay](../../../../packages/legacy/web/app/lib/session/replay.ts) compares the log identity before trusting a cursor. A changed log requires a fresh snapshot. For the same log the next subscription starts after the last reduced sequence.
4. Control frames arm a 35-second silence watchdog. A local busy stream that disagrees with a continuously idle listing for six seconds can restart sooner. A broken stream retries with backoff from one to fifteen seconds while the session remains selected or busy.
5. A missing local session can resume once through [history](../../../../packages/legacy/web/app/lib/session/history.ts). Concurrent readers of the same session share the reopen within that window. Remote errors follow their own connection state.

Run these tests from the UI package after changing connection lifetime.

```sh
pnpm exec vitest run test/session.connection.test.ts test/sessionLifecycle.test.ts test/session.history.test.ts test/session.streams.test.ts test/streamRecovery.test.ts test/issues.store.test.ts test/extensions.store.test.ts test/settings/userServer.test.ts
```

## Concurrent reads

[The session lifecycle](../../../../packages/legacy/web/app/lib/session/lifecycle.ts) orders successful snapshots separately for the session list, model catalog, ACP agents and permission policy. A slow poll may still update its resource after a later failure. It cannot overwrite a newer success, cross a transport replacement or publish after disposal. Check both completion orders in `test/sessionLifecycle.test.ts` and `test/session.options.test.ts`.

## Session composition

The Pinia store coordinates connection changes, subscriptions and session identity. The action groups below share that instance. Consumers call the store directly.

| Operation | Owner | Result observed by the UI |
| --- | --- | --- |
| Send, deliver now, remove or edit a queued message | [Outbox](../../../../packages/legacy/web/app/lib/session/outbox.ts) | Pending deliveries are identified by session and UUID. A queue edit can also publish text and files for the composer. |
| Choose model, agent mode, effort or permissions | [Options](../../../../packages/legacy/web/app/lib/session/options.ts) | The model catalog and session settings drive pickers. An agent with a pending model probe schedules a cached refresh through the store lifecycle. |
| Answer a permission, question or plan request | [Request actions](../../../../packages/legacy/web/app/lib/session/requests.ts) | A [transcript card](../../../../packages/legacy/web/app/components/transcript/request) submits the session and request IDs. The [reducer](../../../../packages/legacy/web/app/lib/session/reducer.ts) clears a matching pending ID when its resolution event arrives. |
| File and MCP suggestions, context compaction and shell execution | [Composer commands](../../../../packages/legacy/web/app/lib/session/commands.ts) | Compaction runs once per session at a time. Code blocks register the command ID before dispatch so a fast stream event cannot duplicate the shell card. [Inline history](../../../../packages/legacy/web/app/lib/session/inlineShells.ts) remembers the latest 200 IDs across reloads. |
| Keep or restart a session stream | [Stream actions](../../../../packages/legacy/web/app/lib/session/streams.ts) | Retain the selected session and busy streams within the connection budget. Retry a broken stream only while needed. A persistent idle listing for a busy local stream triggers a restart after the last reduced sequence. |
| Archive, delete or reopen | [History](../../../../packages/legacy/web/app/lib/session/history.ts) | Archive follows all listed descendants. Delete first detaches direct children. File, search and terminal readers share one resume per session through [the lifecycle](../../../../packages/legacy/web/app/lib/session/lifecycle.ts), then retry each closed-session read once. |
| Receive the authoritative history | [Subscription](../../../../packages/legacy/web/app/lib/session/subscription.ts) | Incoming events can arrive before the delivery promise resolves. Keep delivery bookkeeping separate from reducing the stream. |

Run `pnpm exec vitest run test/delivery.test.ts test/session.options.test.ts test/session.commands.test.ts test/session.requests.test.ts test/question.test.ts`. For a new operation, check which instance owns its state, how a late response is identified and what a second caller can observe.

### Reply from the transcript or inbox

[Request replies](../../../../packages/legacy/web/app/lib/session/requests.ts) map permission and plan decisions to generated values and build answered-question payloads. The transcript accepts multi-part answers and supplies empty strings for missing feedback. The [inbox](../../../../packages/legacy/web/app/stores/inbox.store.ts) can reply without opening the session. It sends one selected option, forwards only the first suggested rule for permanent approval and omits unused comments and plan feedback. It requires a connected client. The transcript retains its optional client lookup.

Both callers wait for stream updates before clearing pending requests. Inbox interruption remains a direct client action. Only the active session's turn commands manage local recovery and stream restart. Compare exact arguments and pending state in [session request tests](../../../../packages/legacy/web/test/session.requests.test.ts).

## Follow a session across actions

[Lifecycle](../../../../packages/legacy/web/app/lib/session/lifecycle.ts) captures the connection version when a model, agent, mode, session or preference request starts. Only a successful response advances that resource's sequence. A later failure leaves an earlier success eligible. A disconnect or disposal invalidates the response even when the same client object returns. Selection, list membership and history operations share this boundary. Preference loading also records the first valid read when a newer save has already supplied the displayed values.

| Intent | Owner | Handoff and invariant |
| --- | --- | --- |
| Create or fork | [Creation](../../../../packages/legacy/web/app/lib/session/creation.ts) | Both paths install a fresh snapshot, record membership, move the ID to the front exactly once and select it. Local effort and a fork draft are visible before opening. A response from a retired client cannot enter the current store. |
| Find a session | [List](../../../../packages/legacy/web/app/lib/session/list.ts) | Search and history read `orderedSessions`. The sidebar groups `sessionList`, which excludes archived rows. Changing presentation order should leave the stored order intact. |
| Apply a poll | [List](../../../../packages/legacy/web/app/lib/session/list.ts) and [lifecycle](../../../../packages/legacy/web/app/lib/session/lifecycle.ts) | Each in-flight read tracks changed IDs, including outstanding deletions. Merge untouched IDs in server order, preserving local membership changes at their current positions. Release the reader even on failure. An older success cannot replace a newer success. |
| Archive or delete | [History](../../../../packages/legacy/web/app/lib/session/history.ts) | Capture the original session and client before visiting children. Switching servers retires the remaining actions. Each client tracks its own pending deletions so a late failure cannot insert an old row into a new directory. |
| Observe completion | [Streams](../../../../packages/legacy/web/app/lib/session/streams.ts) | A live stream keeps its own metadata and uses the listed status for recovery. Without a stream, an unread update follows a busy-to-idle transition for a previously read local background session. |
| Rename, pin or mark read | [Metadata](../../../../packages/legacy/web/app/lib/session/metadata.ts) | Merge per field. A delayed pin acknowledgement must leave a newer title intact. Preserve pending edits across a poll. A refused rename must restore the last applicable title, even when two requests overlap. |
| Stop a turn | [Turn commands](../../../../packages/legacy/web/app/lib/session/turnActions.ts) and [turn state](../../../../packages/legacy/web/app/lib/session/turnState.ts) | An idle reply settles immediately. After four seconds a still-busy turn may need a stream restart. Check client, store lifetime, snapshot and start time again. A permission, question, plan, computer access or demo review request explains the wait. |
| Rewind | [Turn commands](../../../../packages/legacy/web/app/lib/session/turnActions.ts) | Request code and conversation first. Check the original session and client before a conversation-only fallback and before publishing a restored prompt. |
| Edit this device | [Preferences](../../../../packages/legacy/web/app/lib/session/preferences.ts) | Reads and saves share one sequence. The first completed current-client read enables [theme synchronization](../../../../packages/legacy/web/app/composables/settings/useDeviceSettings.ts). A refused remote-start switch rolls back only while its optimistic snapshot is current. The [device store](../../../../packages/legacy/web/app/stores/device.store.ts) exposes a detached settings value. |
| Refresh the model catalog | [Options](../../../../packages/legacy/web/app/lib/session/options.ts) | Startup and device settings request the catalog. Focus refreshes can also reconcile the current model. The newest successful response wins. |

### Reproduce a race

1. Hold a list response, create a session and rename an existing row. Release the poll. Check the new ID occurs once, the title survives and untouched rows still refresh.
2. Hold an interrupt response, finish the turn and start another in the same session. Release the reply and advance timers. The new turn must keep its subscription.
3. Start a settings read, save the switch and complete the old read last. Check the switch and the settings form agree.

From `packages/legacy/web`, run `pnpm exec vitest run test/session.{creation,list,metadata,turn,preferences}.test.ts test/turnState.test.ts test/settings/deviceSnapshot.test.ts`. For host cancellation and URL cleanup, follow [session entry](../components/session/ARCHITECTURE.md).

## Resolve a domain client

[useSessionClient](../../../../packages/legacy/web/app/lib/session/client.ts) binds a domain store to its Pinia window during setup. Each call to `client()` resolves the currently selected transport and fails when disconnected. `connected` is reactive. Optional operations retain their own fallback policy. For a multi-step operation capture the source before awaiting and verify its identity before publishing results. SSH keeps a local client during tunnel switches. Run `pnpm exec vitest run test/session.client.test.ts` to exercise two windows and a replacement client.

## Provider preferences

[Search](../../../../packages/legacy/web/app/stores/searchSettings.store.ts) and [classification](../../../../packages/legacy/web/app/stores/classifier.store.ts) calculate effective choices independently. [useProviderSettings](../../../../packages/legacy/web/app/lib/providers/settings.ts) applies each result or rollback only within its original connection lifetime. Disconnecting and reconnecting to the same client also retires earlier requests. Reproduce delayed reads and rejected edits in `test/providerSettings.test.ts`.

## Plugin detail lookup

[Extensions](../../../../packages/legacy/web/app/stores/extensions.store.ts) resolves plugin links by ID in the current folder's catalog. A missing row or different folder triggers a read without replacing the visible list. [Page](../../../../packages/legacy/web/app/components/extensions/Page.vue) opens matching results only while the request is current. See the [store tests](../../../../packages/legacy/web/test/extensions.store.test.ts).

## Scheduled tasks

The [scheduled page](../../../../packages/legacy/web/app/components/scheduled/Page.vue) polls every five seconds for externally started runs. Concurrent readers share the [schedule list](../../../../packages/legacy/web/app/stores/schedule.store.ts) and open history refresh. After a mutation the page forces a fresh read. Disconnecting retires the pending request. The [tests](../../../../packages/legacy/web/test/schedule.store.test.ts) cover slow reads, retry and reconnect.

## Exposing a domain operation

[bindOperations](../../../../packages/legacy/web/app/lib/operations.ts) takes a service resolver and a list of method names. Each store explicitly selects the actions its consumers may call. The resolver runs when the action is invoked, so a component can keep the action across a reconnect. The original service remains the receiver. Synchronous cancellation handles stay synchronous. Adding a method to a transport does not publish it in Pinia.

Use the [enterprise store](../../../../packages/legacy/web/app/stores/enterprise.store.ts) for an example of grouping calls by responsibility. Keep operations with custom arguments, caching, rollback, optional client behavior or multiple requests in the store. The [client tests](../../../../packages/legacy/web/test/session.client.test.ts) exercise window isolation, reconnects, argument forwarding and the exposed names.

## Concurrent reads

[createSharedRead](../../../../packages/legacy/web/app/lib/sharedRead.ts) joins overlapping calls within one store instance. A forced read replaces the pending request. Invalidation releases it without cancelling work for its original callers. Completion only clears the matching request. Each store decides when to invalidate and whether it can still apply a response.

- [Preferences](../../../../packages/legacy/web/app/stores/preferences.store.ts) releases the pending read on edits and reconnects.
- [Providers](../../../../packages/legacy/web/app/stores/providers.store.ts) shares the list request but retains successful presets across edits.
- [Schedules](../../../../packages/legacy/web/app/stores/schedule.store.ts) shares polls and checks the list revision before updating the page.

The [ordering test](../../../../packages/legacy/web/test/sharedRead.test.ts) rejects a superseded request while another reader joins the replacement.

## Recent folders

The [environment store](../../../../packages/legacy/web/app/stores/environment.store.ts) owns `listRecentFolders`. Session drafts and destinations, device import pickers, extension paths and schedule choices share one outstanding read. Settlement releases it for the next request. A connection change retires pending reads even when reusing the same transport. Ordinary failures reach callers unchanged, preserving each fallback. See [environment store tests](../../../../packages/legacy/web/test/environment.store.test.ts).

## Inbox pagination and live changes

The [inbox store](../../../../packages/legacy/web/app/stores/inbox.store.ts) buffers live changes during both refresh and pagination. A late page cannot restore removed sessions or overwrite newer counts. Refresh replaces the pending read and its buffer. An obsolete request cannot report an error or release a newer page's lock. See [inbox tests](../../../../packages/legacy/web/test/inbox.store.test.ts).

## Session protocol

[Session protocol mappings](../lib/session/protocol/ARCHITECTURE.md) translate permission modes, session and cloud states, background reasons and usage reports. Adapters use these contracts directly. Session history, live delivery and replay own the order in which events reach the reducer.

## Transcript positions

The reducer decides when a conversation rewind applies and when an abandoned reply can be cleared outside a turn. [Transcript items](../../../../packages/legacy/web/app/lib/session/transcript/items.ts) owns the ordered rows and lookup table together. An append returns the stored row so delta and shell handlers mutate the Vue proxy. Lookup uses both kind and ID. Removing a duplicate exposes the earlier row. Rewinding removes the user checkpoint itself and every later row before the reducer adds the marker. A missing checkpoint leaves existing rows intact.

[Position tests](../../../../packages/legacy/web/test/transcriptItems.test.ts) cover reactive identity, shared IDs, cancellation and checkpoint boundaries.

### Hook and worktree runs

[Run projections](../../../../packages/legacy/web/app/lib/session/transcript/runs.ts) translate each generated event into a complete card snapshot. A hook uses its run ID and a worktree uses its setup ID. Both go through `transcriptItems.upsertRun`. The first snapshot sets the position. Subsequent snapshots update the existing object, replacing the step list and output without moving the card. A missing setup has no effect. The [reducer tests](../../../../packages/legacy/web/test/reducer.test.ts) check object identity across progress and completion.

### Assistant messages

[Assistant messages](../../../../packages/legacy/web/app/lib/session/transcript/assistant.ts) merge ephemeral deltas and durable snapshots on the same indexed row. Tool-only messages retain grouping metadata without inserting an empty row. The reducer owns event order, turn status and token accounting.

The next visible block closes a thinking interval. The final snapshot carries each measured interval by its original content index. A zero duration stays zero. Missing intervals remain unknown.

On conversation rewind the transcript returns the removed suffix. Assistant messages clear timers and tool ownership for discarded groups. A surviving assistant or tool row keeps its group intact even when other calls fall beyond the checkpoint.

## Selection and recovery across connections

[Session selection](../../../../packages/legacy/web/app/stores/session.store.ts) reserves a selection revision before refreshing a work link. A later selection, replacement client or disposed store invalidates that revision. [Selection tests](../../../../packages/legacy/web/test/session.selection.test.ts) complete list reads out of order.

[Session list](../../../../packages/legacy/web/app/lib/session/list.ts) gives an explicit selection priority. Otherwise the first ID in the accepted server order wins. A cached transcript cannot restore a removed row during navigation. Failed deletion restores the original preference.

Each [subscription](../../../../packages/legacy/web/app/lib/session/subscription.ts) releases its own watchdog and registry entry by handle identity. [Stream trimming](../../../../packages/legacy/web/app/lib/session/streams.ts) snapshots only the selected stop handles so synchronous cleanup cannot overwrite a replacement stream.

Both [rewind modes](../../../../packages/legacy/web/app/lib/session/turnActions.ts) check the originating client, session snapshot and lifecycle before surfacing a failure or restoring a draft. A failed conversation-only retry still reaches the active caller.

[History](../../../../packages/legacy/web/app/lib/session/history.ts) checks client identity before and after resuming a closed session. Operations on the same client share one reopen. Reusing the session ID on a different client starts a new recovery. An obsolete reply cannot update metadata, retry the original command on the new client or release the new lock. See [history tests](../../../../packages/legacy/web/test/session.history.test.ts).

Forgetting an archived or deleted conversation removes only its original stop handle. Subscriptions created during synchronous cleanup stay in the live registry. [History tests](../../../../packages/legacy/web/test/session.history.test.ts) cover the case where stopping a parent opens a child stream.
