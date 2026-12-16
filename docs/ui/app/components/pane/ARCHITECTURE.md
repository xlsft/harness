# Workspace panels and activity

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/pane)

![Workspace panels and their lifetimes. The host owns layout. Each feature retires work when its session or selection changes.](architecture.svg)

[Session activity](../../../../../packages/legacy/web/app/lib/session/activity.ts) reads event order and ignores missing IDs. [Agents](../../../../../packages/legacy/web/app/components/agents/Pane.vue) and [Tasks](../../../../../packages/legacy/web/app/components/tasks/Pane.vue) supply their domain rows to [UiActivityPanel](../../../../../packages/legacy/web/modules/ui/components/data/activity-panel/ActivityPanel.vue). Each panel owns clearing finished rows. [Details](../../../../../packages/legacy/web/app/components/details/Pane.vue) builds one summary per supported capability. [Plan items](../../../../../packages/legacy/web/app/lib/session/todoWork.ts) count only linked IDs on in-progress items. A queued agent counts as active. Task output supplies the first localhost port, when present.

Change the predicate once when introducing a state. Verify summaries, rows and plan counts with `pnpm exec vitest run test/tasksActivity.test.ts test/todoWork.test.ts`.

## Escape priority

[PaneHost](../../../../../packages/legacy/web/app/components/pane/Host.vue) and [session shortcuts](../../../../../packages/legacy/web/app/composables/accessibility/useShortcuts.ts) defer to the same [overlay check](../../../../../packages/legacy/web/app/lib/a11y/keyboard.ts). Escape reaches focused controls first. A full-screen host consumes the bubbling event at the document before the window can interrupt a running turn. Holding Escape cannot dismiss another layer or interrupt the turn through key repeat. A fresh press after leaving full screen can interrupt it. The [integration test](../../../../../packages/legacy/web/test/paneHost.test.ts) mounts both listeners.

[PageHeader](../../../../../packages/legacy/web/app/components/page/Header.vue) owns the native drag region and window inset. Sidebar controls are the default. Fullscreen panes request Back and session creation requests no controls. PaneHost owns the exit action and Escape precedence.

## Panel data and actions

| Surface | Owner and lifetime | Coverage |
| --- | --- | --- |
| Tasks and agents | [Activity icons](../../../../../packages/legacy/web/app/lib/panes/activity.ts) keep running tasks and workflows animated and agents static. [Tasks](../../../../../packages/legacy/web/app/components/tasks/Pane.vue) groups agents by phase in one pass and computes counts per graph change. Timer ticks reuse both results. Undeclared phases come first, then declared phases in order, including empty ones. | [Activity tests](../../../../../packages/legacy/web/test/tasksActivity.test.ts) |
| [Browser navigation and tabs](../browser/ARCHITECTURE.md) | Changing tabs replaces the address draft. Disconnecting clears it. | [Browser tests](../../../../../packages/legacy/web/test/sessionBrowser.test.ts) |
| [Session details and destinations](../details/ARCHITECTURE.md) | A remote machine offers copy actions. Local sessions can also open a terminal. | [Details](../../../../../packages/legacy/web/app/components/details/Pane.vue) |
| [File tabs and previews](../files/ARCHITECTURE.md) | Closing a preview releases its read and cached bytes. Each viewer owns its URL. | [Workspace tests](../../../../../packages/legacy/web/test/fileWorkspace.test.ts) |
| [Simulator input and frames](../simulator/ARCHITECTURE.md) | Changing devices retires the frame stream, gestures and queued text together. | [Simulator tests](../../../../../packages/legacy/web/test/simulatorPane.test.ts) |
| [Side chat selection and streams](../sideChat/ARCHITECTURE.md) | Drafts belong to tabs. A late list cannot restore a removed tab. | [Side chat tests](../../../../../packages/legacy/web/test/sidechat.test.ts) |
| [Terminal replay and rendering](../terminal/ARCHITECTURE.md) | The view owns the connection. The renderer releases its own observers and subscriptions. | [Renderer tests](../../../../../packages/legacy/web/test/terminalEmulator.test.ts) |
| Artifacts | The page and pane share the [list lifecycle](../artifacts/ARCHITECTURE.md) and own independent selections. | [Artifact tests](../../../../../packages/legacy/web/test/artifactsPage.test.ts) |

## Embedded content

The [Visual card](../../../../../packages/legacy/web/app/components/transcript/output/Visual.vue) and [Visual pane](../../../../../packages/legacy/web/app/components/visual/Pane.vue) each mount [useVisualFrame](../../../../../packages/legacy/web/app/composables/panes/useVisualFrame.ts) with a separate nonce. Both keep the scripts-only iframe sandbox. The composable rebuilds the themed document, checks the sending window and nonce before accepting a message, rotates the nonce on replay and on changes to the session, visual ID, HTML or theme, and removes the listener on unmount. Queued messages and height reports are rejected before Vue replaces the old frame. Only the card uses reported heights. The pane fills its workspace. Check both message guards and disposal in [visual frame tests](../../../../../packages/legacy/web/test/visualFrame.test.ts).

## Streaming connections

[Browser](../../../../../packages/legacy/web/app/lib/browser/connection.ts) and [terminal](../../../../../packages/legacy/web/app/lib/terminal/connection.ts) supply distinct service paths and protocols to the [agent socket adapter](../../../../../packages/legacy/web/modules/rpc/runtime/socket.ts). The adapter retains the deployment prefix, removes query and fragment, offers the fresh ticket in a subprotocol and detaches callbacks before closing. Browser commands, terminal replay, reconnect decisions and queue limits remain local to each connection. [Socket tests](../../../../../packages/legacy/web/test/agentSocket.test.ts) exercise text, binary frames and ticket renewal.

Each connection creates independent typed events through `createSocketEvent`. Dispatch snapshots its listeners in registration order. Adding or removing a listener during delivery affects the next event. Subscriptions survive socket replacement and repeated unsubscribe calls are safe. See the [terminal listener test](../../../../../packages/legacy/web/test/terminal.test.ts).

The [retry timer](../../../../../packages/legacy/web/modules/rpc/runtime/socket.retry.ts) belongs to one connection. The first retry waits 250 ms. Further delays double up to five seconds, with eight retries by default. Opening successfully restores the retry budget. Closing cancels the timer and discards late tickets or failures. Browser closure and terminal exit remain separate protocol decisions. [Reconnect tests](../../../../../packages/legacy/web/test/socketReconnect.test.ts) cover cancellation during startup and backoff, the delay cap, disabled retries and recovery.

## Suppressing repeated requests

[Shown history](../../../../../packages/legacy/web/app/lib/session/shown.ts) keeps the most recent 200 accepted IDs for each channel. Show requests wait for their active session and use Nuxt state `show-applied` with `harness-shown`. Notifications use `harness-notified` and an app-local list. They expire after five minutes and are recorded before the focus check so returning to the background cannot replay them. Blocked storage still allows in-memory suppression. See [history tests](../../../../../packages/legacy/web/test/shownHistory.test.ts).

## Register a pane without introducing a cycle

1. Add the stable key, width constraints and optional shortcuts to [registry.ts](../../../../../packages/legacy/web/app/lib/panes/registry.ts). Layout, storage and menu code read only this metadata.
2. Add the same key to [views.ts](../../../../../packages/legacy/web/app/lib/panes/views.ts). The typed table requires a lazy component for every key. Only [Host.vue](../../../../../packages/legacy/web/app/components/pane/Host.vue) imports the table. A pane can now use layout actions without those actions loading the pane again.
3. Describe the behavior owner in [the map](../../../../../packages/legacy/web/scripts/architecture/interactions.mjs) and run `node --test scripts/architecture/check.test.mjs` after Nuxt preparation. UI CI walks static imports, type imports, auto-imports, Vue views and lazy edges and prints a cycle path on failure. Keep contract definitions independent of their consuming views and transports.
