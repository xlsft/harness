# Session creation and navigation

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/session)

![Create.vue coordinates useSessionOptions, useSessionDefaults, Destination selection. The creator owns the request. Subscription recovery stays with the session store.](architecture.svg)

[Create](../../../../../packages/ui/app/components/session/Create.vue) owns the submission. It combines the destination, prompt, attachments and resolved options, starts the session and navigates to it. Follow the local, remote host and fork branches separately when extending the request. They accept different inputs.

- [useSessionOptions](../../../../../packages/ui/app/composables/session/useSessionOptions.ts) reconciles the model and engine against available agents, policy, effort choices and fork state. Add constraints here so the controls and submitted choice agree.
- [useSessionDefaults](../../../../../packages/ui/app/composables/session/useSessionDefaults.ts) reads and writes remembered choices. Keep fallback and storage compatibility here.
- [GroupMenu](../../../../../packages/ui/app/components/session/GroupMenu.vue) reports a folder or pin action to the sidebar. Its checkmark and the sidebar ticker use the same [ancestor lookup](../../../../../packages/ui/app/lib/issues/folder.ts). A binding inherited from a parent has a different label from a direct binding.

After creation the [session store](../../stores/ARCHITECTURE.md) owns stream recovery. A component can disappear while a turn continues.

Run `pnpm exec vitest run test/sessionOptions.test.ts test/sessionCreateMenus.test.ts test/sessionDestinations.test.ts test/sessionCopyPath.test.ts` from the UI package.

## Before a session has an ID

[useSessionPrompt](../../../../../packages/ui/app/composables/session/useSessionPrompt.ts) binds the [shared input](../composer/ARCHITECTURE.md) to a route draft and a pending deep link. A nonempty prompt distinct from the current draft starts a new paragraph. Taking a link clears the pending value and retains the folder warning locally. The create screen can take an earlier link once loading finishes. Neither path submits the message. Cover both entry orders in `test/composerInput.test.ts`.

## Header composition

[The session page](../../../../../packages/ui/app/pages/index.vue) places [session controls](../../../../../packages/ui/app/components/session/Header.vue) in the [page header](../../../../../packages/ui/app/components/page/Header.vue). The page header owns the drag region and sidebar buttons. The session content supplies the active title, pane shortcuts and tools menu. Other pages can retain the plain header without loading session controls.

[useSidebarControls](../../../../../packages/ui/app/composables/navigation/useSidebarControls.ts) binds the header to the sidebar's shared column and overlay state. On a narrow browser screen, Sessions opens the overlay. Desktop reserves room for window controls when the sidebar collapses. Exercise both layouts in `test/sidebarHeader.test.ts` and the slotted controls in `test/composerTools.test.ts`.

## Remote prompt fields

[Move](../../../../../packages/ui/app/components/session/Move.vue) and [RemoteStart](../../../../../packages/ui/app/components/session/create/RemoteStart.vue) bind their prompt to the plain [multiline control](../../../modules/ui/ARCHITECTURE.md). Each owner still decides when to send and which session or destination receives the text. Verify prompt submission in `test/remoteStart.test.ts`.

## Sidebar menus

[Menu](../../../../../packages/ui/app/components/session/Menu.vue) and [GroupMenu](../../../../../packages/ui/app/components/session/GroupMenu.vue) share [useSidebarMenu](../../../../../packages/ui/app/composables/session/useSidebarMenu.ts). Each view decides whether its row has local folder actions. The composable resolves the current path on click, closes the menu before dispatch and routes failures to the relevant row. Clipboard errors stay with [useCopyText](../../../../../packages/ui/app/composables/platform/useCopyText.ts).

For a sub-session, `useSessionTargets` offers the current window on every host. A browser can also open the current path with only the selected session ID in the query. Exports use the library store and [download helper](../../../../../packages/ui/app/lib/download.ts) on both hosts. Verify host choices, path changes and download contents in `test/sessionCopyPath.test.ts`.

## Handoff to the transcript

[useSessionLaunch](../../../../../packages/ui/app/composables/session/useSessionLaunch.ts) owns the submission lock, waiting state and transition to a session URL. All three paths remove the creation parameters `new`, `cwd`, `fork` and `draft`, replacing the session ID and preserving unrelated query values such as open panes.

| Destination | Before navigation | First message |
| --- | --- | --- |
| Local or continued here | Read attachments before creating the session. The store selects it. Clear the issue parameter after scheduling the link. | Send after navigation. A rejection restores the text in the new session and reports any need to attach files again. |
| Always-on host or cloud | Normalize the repository, submit the work once and poll while queued or preparing. Await the session list before navigating. | The host takes the prompt with the work request. |
| Another machine | [RemoteStart](../../../../../packages/ui/app/components/session/create/RemoteStart.vue) supplies the started ID. A failed list refresh can recover on the next poll. | The remote start request already carries the message. |

Exercise the ordering, query cleanup and different list failure policies in `test/sessionLaunch.test.ts`.

A host poll belongs to the mounted draft and connection. Closing the form stops local checks. Only an explicit Cancel asks the host to cancel work. Late checks cannot clear a newer submission lock or navigate after a connection change. A local first message can still be sent after the session has replaced an initially empty screen.
