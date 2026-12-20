# Session creation and navigation

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/session)

![New session ownership. The first message belongs to the original connection even when navigation unmounts the draft.](architecture.svg)

[Create](../../../../../packages/legacy/web/app/components/session/Create.vue) collects destination, prompt, attachments and resolved options. The launch composable sequences submission and navigation. The store translates the chosen options into a request.

- [useSessionOptions](../../../../../packages/legacy/web/app/composables/session/useSessionOptions.ts) reconciles the model and engine against available agents, policy, effort choices and fork state. Add constraints here so the controls and submitted choice agree.
- [useSessionDefaults](../../../../../packages/legacy/web/app/composables/session/useSessionDefaults.ts) reads and writes remembered choices. Keep fallback and storage compatibility here.
- [GroupMenu](../../../../../packages/legacy/web/app/components/session/GroupMenu.vue) reports a folder or pin action to the sidebar. Its checkmark and the sidebar ticker use the same [ancestor lookup](../../../../../packages/legacy/web/app/lib/issues/folder.ts). A binding inherited from a parent has a different label from a direct binding.

After creation the [session store](../../stores/ARCHITECTURE.md) owns stream recovery. A component can disappear while a turn continues.

Run `pnpm exec vitest run test/sessionOptions.test.ts test/sessionCreateMenus.test.ts test/sessionDestinations.test.ts test/sessionCopyPath.test.ts` from the UI package.

## Before a session has an ID

[useSessionPrompt](../../../../../packages/legacy/web/app/composables/session/useSessionPrompt.ts) binds the [shared input](../composer/ARCHITECTURE.md) to a route draft and a pending deep link. A nonempty prompt distinct from the current draft starts a new paragraph. Taking a link clears the pending value and retains the folder warning locally. The create screen can take an earlier link once loading finishes. Neither path submits the message. Cover both entry orders in `test/composerInput.test.ts`.

## Header composition

[The session page](../../../../../packages/legacy/web/app/pages/index.vue) places [session controls](../../../../../packages/legacy/web/app/components/session/Header.vue) in the [page header](../../../../../packages/legacy/web/app/components/page/Header.vue). The page header owns the drag region and sidebar buttons. The session content supplies the active title, pane shortcuts and tools menu. Other pages can retain the plain header without loading session controls.

[useSidebarControls](../../../../../packages/legacy/web/app/composables/navigation/useSidebarControls.ts) binds the header to the sidebar's shared column and overlay state. On a narrow browser screen, Sessions opens the overlay. Desktop reserves room for window controls when the sidebar collapses. Exercise both layouts in `test/sidebarHeader.test.ts` and the slotted controls in `test/composerTools.test.ts`.

## Sidebar menus

[Menu](../../../../../packages/legacy/web/app/components/session/Menu.vue) and [GroupMenu](../../../../../packages/legacy/web/app/components/session/GroupMenu.vue) share [useSidebarMenu](../../../../../packages/legacy/web/app/composables/session/useSidebarMenu.ts). Each view decides whether its row has local folder actions. The composable resolves the current path on click, closes the menu before dispatch and routes failures to the relevant row. Clipboard errors stay with [useCopyText](../../../../../packages/legacy/web/app/composables/platform/useCopyText.ts).

For a sub-session, `useSessionTargets` offers the current window on every host. A browser can also open the current path with only the selected session ID in the query. Exports use the library store and [download helper](../../../../../packages/legacy/web/app/lib/download.ts) on both hosts. Verify host choices, path changes and download contents in `test/sessionCopyPath.test.ts`.

## Cloud machines

The environment menu lists accessible instances and opens a service SSH connection through Harness. The guest client creates the session under the assigned Linux user. Browser previews stay on the desktop.

## Handoff to the transcript

[useSessionLaunch](../../../../../packages/legacy/web/app/composables/session/useSessionLaunch.ts) owns the submission lock, waiting state and transition to a session URL. Session creation removes the creation parameters `new`, `cwd`, `fork` and `draft`, replacing the session ID and preserving unrelated query values such as open panes.

| Destination | Before navigation | First message |
| --- | --- | --- |
| Local or continued here | Read attachments before creating the session. The store selects it. Clear the issue parameter after scheduling the link. | Send after navigation. A rejection restores the text in the new session and reports any need to attach files again. |

Exercise the ordering and query cleanup in `test/sessionLaunch.test.ts`.

## Select an existing session

[useSessionNavigation](../../../../../packages/legacy/web/app/composables/session/useSessionNavigation.ts) owns the route decision. The sidebar uses the same computed value to highlight the current row. The new-session form at `/?new=1` needs a route change even though its path is already `/`.

| Entry | Caller prepares | On entering the transcript |
| --- | --- | --- |
| Sidebar, session menu, scheduled runs | Pass a known ID. The sidebar closes its drawer. | Open the session and go to `/`. |
| Inbox | Mark an unread row read. | Select its ID and go to `/`. |
| Search and issue detail | Search closes the modal. Both supply a link destination. | Select the session and include `?session=<id>`. |
| Transcript reference | Call `openLinked` to refresh a missing ID. | Show the transcript without reopening the session. |

[Goal](../../../../../packages/legacy/web/app/components/session/Goal.vue), [Delegate](../../../../../packages/legacy/web/app/components/session/Delegate.vue) and [Attempts](../../../../../packages/legacy/web/app/components/transcript/Attempts.vue) pass `work` to the same [openLinked action](../../../../../packages/legacy/web/app/lib/session/list.ts). The session index identifies missing references for transcript cards and attempt groups using cached sessions, including rows outside the latest listing. The transcript watches changes in missing IDs. Attempt groups check each accepted poll. Work links always refresh the list before selection. A failed refresh leaves the existing selection intact. Only the latest Open action in the mounted comparison can close its panel and return to the root route. Changing groups or leaving the comparison aborts its pending selection without cancelling the shared list refresh. A superseded selection returns false so a late result cannot change the route after a reconnect.

Inside a transcript, selection lets [usePanes](../../../../../packages/legacy/web/app/composables/panes/usePanes.ts) synchronize the URL. It consumes a pane link once, removes the pane query and remembers each session’s own panels. Returning to a session restores its selection. Creation uses a different transition because it must remove draft parameters and replace the current history entry. Run `pnpm exec vitest run test/sessionNavigation.test.ts test/searchModal.test.ts test/issues.detail.test.ts`.

## Folder selection

[useSessionFolder](../../../../../packages/legacy/web/app/composables/session/useSessionFolder.ts) owns recent paths, branch choices and explicit folder selection. The [shared picker](../../../../../packages/legacy/web/app/composables/platform/useFolderPicker.ts) owns native dialog identity and browser visibility. A reconnect or explicit selection cancels the draft's outstanding choice. A retired dialog cannot close a newer one or add a path to the history. See [selection tests](../../../../../packages/legacy/web/test/sessionFolder.test.ts).

## New session draft

[useSessionDraft](../../../../../packages/legacy/web/app/composables/session/useSessionDraft.ts) combines folder, prompt, options and launch state. Local creation reads attachments, remembers accepted choices and schedules issue linking. [Draft tests](../../../../../packages/legacy/web/test/sessionDraft.test.ts) cover creation and retries.

A submission aborted during attachment reads cannot create a session. Local navigation can unmount the form. The first message and failed-send recovery remain tied to the connection that opened the session, even when another server reuses its ID.

Issue preparation belongs to one route visit and connection. Returning to the same issue ignores late successes and failures from the prior visit. Local creation captures the issue before navigation so the backlink survives route cleanup. A new connection cannot reuse the previous branch or issue ID.

Create shares worktree eligibility between the card, footer and request. [useSessionDraft](../../../../../packages/legacy/web/app/composables/session/useSessionDraft.ts) snapshots the destination, issue and prompt. useSessionOptions prepares the local choice and a callback to remember that exact choice after acceptance. [useSessionLaunch](../../../../../packages/legacy/web/app/composables/session/useSessionLaunch.ts) reads the submitted files before creation and verifies the original connection before handing the new ID to the first send. Later edits to the draft survive acceptance.

The creation card and footer bind [Worktree](../../../../../packages/legacy/web/app/components/session/create/Worktree.vue) to the same draft flag. Only the card supplies branch or pull request details. [ProjectImport](../../../../../packages/legacy/web/app/components/session/create/ProjectImport.vue) mounts for the selected local folder. Its preview never starts an import. The Import button submits once, keeps the offer available after a rejected request and displays the returned report without rescanning. Switching folders creates a separate offer, so an older report cannot replace the active one. The [creation controls tests](../../../../../packages/legacy/web/test/sessionCreateControls.test.ts) exercise both switches, dismissal, retry and folder changes.
