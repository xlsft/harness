# Activity across panels

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/pane)

![Workspace panels and their lifetimes. The host owns layout. Each feature retires work when its session or selection changes.](architecture.svg)

[Session activity](../../../../../packages/ui/app/lib/session/activity.ts) reads event order and ignores missing IDs. [Agents](../../../../../packages/ui/app/components/agents/Pane.vue) and [Tasks](../../../../../packages/ui/app/components/tasks/Pane.vue) supply their domain rows to [UiActivityPanel](../../../../../packages/ui/modules/ui/components/data/activity-panel/ActivityPanel.vue). Each panel owns clearing finished rows. [Details](../../../../../packages/ui/app/components/details/Pane.vue) builds one summary per supported capability. [Plan items](../../../../../packages/ui/app/lib/session/todoWork.ts) count only linked IDs on in-progress items. A queued agent counts as active. Task output supplies the first localhost port, when present.

Change the predicate once when introducing a state. Verify summaries, rows and plan counts with `pnpm exec vitest run test/tasksActivity.test.ts test/todoWork.test.ts`.

## Escape priority

[PaneHost](../../../../../packages/ui/app/components/pane/Host.vue) and [session shortcuts](../../../../../packages/ui/app/composables/accessibility/useShortcuts.ts) defer to the same [overlay check](../../../../../packages/ui/app/lib/a11y/keyboard.ts). Escape reaches focused controls first. A full-screen host consumes the bubbling event at the document before the window can interrupt a running turn. Holding Escape cannot dismiss another layer or interrupt the turn through key repeat. A fresh press after leaving full screen can interrupt it. The [integration test](../../../../../packages/ui/test/paneHost.test.ts) mounts both listeners.

## Panel data and actions

| Surface | Owner and lifetime | Coverage |
| --- | --- | --- |
| Tasks and agents | [Activity icons](../../../../../packages/ui/app/lib/panes/activity.ts) keep running tasks and workflows animated and agents static. [Tasks](../../../../../packages/ui/app/components/tasks/Pane.vue) groups agents by phase in one pass and computes counts per graph change. Timer ticks reuse both results. Undeclared phases come first, then declared phases in order, including empty ones. | [Activity tests](../../../../../packages/ui/test/tasksActivity.test.ts) |
| Simulator | The last action stays visible for four seconds. [Shared time](../../../../../packages/ui/app/composables/platform/useNow.ts) releases the clock when its last reader leaves. | [Simulator tests](../../../../../packages/ui/test/simulatorPane.test.ts) |
| Side chat | The [controller](../../../../../packages/ui/app/lib/sidechat/controller.ts) creates a tab when the user chooses a model or effort without an active tab. Later choices update the current tab. | [Side chat tests](../../../../../packages/ui/test/sidechat.test.ts) |
| Files | The [workspace](../../../../../packages/ui/app/composables/files/useFileWorkspace.ts) shares a directory read across reveal, expansion and refresh. Session, folder, connection or ignored-file visibility changes retire old reads. Preview, pinning, selection and close fallback reuse a pending tab read. Later selections revalidate the ETag. A refresh after a write can supersede an older read. | [Workspace tests](../../../../../packages/ui/test/fileWorkspace.test.ts) |
| Details | [Session menus](../../../../../packages/ui/app/composables/session/useSessionMenus.ts) own folder and branch actions. A local machine can open a terminal. Remote machines offer copy actions. Relay navigation requires both an active relay and a URL. | [Details](../../../../../packages/ui/app/components/details/Pane.vue) |
| Artifacts | The page and pane share the [list lifecycle](../artifacts/ARCHITECTURE.md) and own independent selections. | [Artifact tests](../../../../../packages/ui/test/artifactsPage.test.ts) |

## Embedded content

The [Visual card](../../../../../packages/ui/app/components/transcript/output/Visual.vue) and [Visual pane](../../../../../packages/ui/app/components/visual/Pane.vue) each mount [useVisualFrame](../../../../../packages/ui/app/composables/panes/useVisualFrame.ts) with a separate nonce. Both keep the scripts-only iframe sandbox. The composable rebuilds the themed document, checks the sending window and nonce before accepting a message, rotates the nonce on replay and on changes to the session, visual ID, HTML or theme, and removes the listener on unmount. Queued messages and height reports are rejected before Vue replaces the old frame. Only the card uses reported heights. The pane fills its workspace. Check both message guards and disposal in [visual frame tests](../../../../../packages/ui/test/visualFrame.test.ts).

## Streaming connections

[Browser](../../../../../packages/ui/app/lib/browser/connection.ts) and [terminal](../../../../../packages/ui/app/lib/terminal/connection.ts) supply distinct service paths and protocols to the [agent socket adapter](../../../../../packages/ui/modules/rpc/runtime/socket.ts). The adapter retains the deployment prefix, removes query and fragment, offers the fresh ticket in a subprotocol and detaches callbacks before closing. Browser commands, terminal replay, reconnect decisions and queue limits remain local to each connection. [Socket tests](../../../../../packages/ui/test/agentSocket.test.ts) exercise text, binary frames and ticket renewal.

Each connection creates independent typed events through `createSocketEvent`. Dispatch snapshots its listeners in registration order. Adding or removing a listener during delivery affects the next event. Subscriptions survive socket replacement and repeated unsubscribe calls are safe. See the [terminal listener test](../../../../../packages/ui/test/terminal.test.ts).

The [retry timer](../../../../../packages/ui/modules/rpc/runtime/socket.retry.ts) belongs to one connection. The first retry waits 250 ms. Further delays double up to five seconds, with eight retries by default. Opening successfully restores the retry budget. Closing cancels the timer and discards late tickets or failures. Browser closure and terminal exit remain separate protocol decisions. [Reconnect tests](../../../../../packages/ui/test/socketReconnect.test.ts) cover cancellation during startup and backoff, the delay cap, disabled retries and recovery.

## Local preview ownership

[FileViewer](../../../../../packages/ui/app/components/files/FileViewer.vue), [useSentFilePreview](../../../../../packages/ui/app/composables/files/useSentFilePreview.ts) and [ProseImg](../../../../../packages/ui/app/components/prose/ProseImg.vue) give [createFilePreview](../../../../../packages/ui/app/lib/files/preview.ts) the current watcher's cleanup callback. Replacing the file, displaying SVG source or disposing the viewer releases its object URL. Late reads cannot allocate another URL. [Sent files](../../../../../packages/ui/app/composables/files/useSentFiles.ts) pin the renderer MIME for PDF and SVG. Markdown shares bytes through the store but each mounted image owns its own URL. Remote and caller-supplied URLs stay untouched.

[Sent](../../../../../packages/ui/app/components/files/Sent.vue) keeps HTML in a scripts-only sandbox. Its preview controller binds every read to the session and file, decodes Markdown and prepares a separate HTML document per selection. Changing sessions releases the previous URL even when the same file object is selected. See [preview tests](../../../../../packages/ui/test/sentPreview.test.ts).

## Suppressing repeated requests

[Shown history](../../../../../packages/ui/app/lib/session/shown.ts) keeps the most recent 200 accepted IDs for each channel. Show requests wait for their active session and use Nuxt state `show-applied` with `harness-shown`. Notifications use `harness-notified` and an app-local list. They expire after five minutes and are recorded before the focus check so returning to the background cannot replay them. Blocked storage still allows in-memory suppression. See [history tests](../../../../../packages/ui/test/shownHistory.test.ts).

## Register a pane without introducing a cycle

1. Add the stable key, width constraints and optional shortcuts to [registry.ts](../../../../../packages/ui/app/lib/panes/registry.ts). Layout, storage and menu code read only this metadata.
2. Add the same key to [views.ts](../../../../../packages/ui/app/lib/panes/views.ts). The typed table requires a lazy component for every key. Only [Host.vue](../../../../../packages/ui/app/components/pane/Host.vue) imports the table. A pane can now use layout actions without those actions loading the pane again.
3. Describe the behavior owner in [the map](../../../../../packages/ui/scripts/architecture/map.mjs) and run `node --test scripts/architecture/check.test.mjs` after Nuxt preparation. UI CI walks static imports, type imports, auto-imports, Vue views and lazy edges and prints a cycle path on failure. Keep contract definitions independent of their consuming views and transports.

[Browser state](../../../../../packages/ui/app/lib/browser/state.ts) describes tabs, viewport, input and live actions. Both the socket decoder and the session reducer use its conversions. The [browser API](../../../../../packages/ui/app/lib/browser/types.ts) describes opening and installing the browser and re-exports those state types for existing consumers.

Manual refresh and power commands share one device-list lifecycle in [useSessionSimulator](../../../../../packages/ui/app/composables/simulator/useSessionSimulator.ts). A selection change switches the frame stream synchronously. Refreshing the same device reconciles boot state without replacing a healthy stream. Input and subscriptions target the same local, available, booted device.

A final side chat answer releases its stream immediately. Delayed stop responses, errors and cleanup from that question cannot cancel or overwrite the next answer in the same tab.

[PageHeader](../../../../../packages/ui/app/components/page/Header.vue) owns the native drag region and window inset. Sidebar controls are the default. Fullscreen panes request Back and session creation requests no controls. PaneHost owns the exit action and Escape precedence.

## External commands

The Details panel supplies the pull request URL and keeps the status, number and tooltip in its own slot. See [external destinations](../app/ARCHITECTURE.md#external-destinations) for the host behavior.

## Terminal screen

View owns the connection. [Emulator](../../../../../packages/ui/app/components/terminal/Emulator.vue) binds its host to [useTerminalScreen](../../../../../packages/ui/app/composables/terminal/useTerminalScreen.ts), which loads xterm and fonts, maps appearance and opens links through the desktop adapter. A fresh attach clears queued replay before rendering. Closing the pane releases input, resize and title subscriptions, the observer and pending animation frame. Only xterm disposal waits for the initial viewport tick. [Renderer tests](../../../../../packages/ui/test/terminalEmulator.test.ts) cover early replay and cleanup.

## Simulator input

[createSimulatorInput](../../../../../packages/ui/app/lib/simulator/input.ts) converts frame coordinates to relative taps and swipes. It groups characters for 150 ms and flushes text before named keys or shortcuts. [useSessionSimulator](../../../../../packages/ui/app/composables/simulator/useSessionSimulator.ts) owns that input buffer alongside the frame stream. Detaching a stream discards unfinished gestures and pending text. The pane binds the image, pointer and key handlers. Home and Lock use the same device owner.

Only the pointer that started a gesture can finish it. Pointer cancellation and lost capture release the gesture without clearing queued text. Changing devices resets both. [Simulator tests](../../../../../packages/ui/test/simulatorPane.test.ts) exercise simultaneous pointers and cancellation.

## Browser navigation

[useSessionBrowser](../../../../../packages/ui/app/composables/browser/useSessionBrowser.ts) owns the connection, Chrome installation and browser lifetime. [useBrowserNavigation](../../../../../packages/ui/app/composables/browser/useBrowserNavigation.ts) consumes tab snapshots and dispatches commands through the current socket. Same-tab updates preserve address edits. A tab switch replaces the draft with the new address. Disconnect clears it. The pane renders both history buttons from one list and copies the actual page URL. [Navigation tests](../../../../../packages/ui/test/sessionBrowser.test.ts) cover an agent switching tabs during editing.

## Side chat selection

[useSideChat](../../../../../packages/ui/app/composables/sidechat/useSideChat.ts) binds a controller to one local session and connection. Replacing or disposing the pane retires focus and close callbacks. [SideChatController](../../../../../packages/ui/app/lib/sidechat/controller.ts) owns per-tab drafts, selection and answer streams. The first question, model and effort actions share one initial tab request. Late list responses preserve new tabs and exclude removed ones. See [controller tests](../../../../../packages/ui/test/sidechat.test.ts) and [pane tests](../../../../../packages/ui/test/sideChatPane.test.ts).

[useFileWorkspace](../../../../../packages/ui/app/composables/files/useFileWorkspace.ts) owns the tree, refresh timing and session scope. [useFileTabs](../../../../../packages/ui/app/composables/files/useFileTabs.ts) owns one replaceable preview, pinned files, per-path source preferences and conditional reads. Closing or replacing a preview releases its cached content, ETag, error and pending request. An obsolete response cannot populate a reopened path. Pinning a background preview leaves selection and active reads untouched. The pane sends a path instead of mutating tab objects.
