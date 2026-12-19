# UI actions and related product decisions

Reviewed on 15 December 2026. This list tracks open questions from the Nuxt UI and TypeScript review. The review traced controls in `packages/legacy/web/app/components` and `packages/legacy/web/app/pages` through their callers, events and handlers. The steps below are reproduction instructions based on source inspection. They have not been run in a browser.

The UI entries cover enabled controls reachable through the application. Disabled previews, already selected choices and unused component variants are excluded. Check off each entry after verifying the affected path.

## Missing handlers

- [x] **Send output to chat** — The task pane sends the latest output as a separate user message. The transcript displays its task ID and uses the tool output renderer. Covered by task and user message tests.
- [x] **Fork to continue** — The ended composer starts a fork, guards duplicate clicks and reports failures. Unsupported sessions omit the action. Covered in [composer tests](../../packages/legacy/web/test/modelAvailability.test.ts).
- [x] **Outputs file names** — The last three distinct successful edits open by full path. Equal basenames display their paths. Covered by session details tests.
- [x] **User attachment chips** — File chips open a text or supported PDF preview with a download action. Other formats download directly. Covered by media tests.

## Error notice actions

Open a transcript with an [error-level notice](../../packages/legacy/web/app/lib/session/reducer.ts#L686). The mock session [Referral bonus regression](../../packages/legacy/web/test/fixtures/session/scenario.ts#L59) includes a [provider overload notice](../../packages/legacy/web/test/fixtures/session/scenario.ts#L313). Use the buttons inside that notice. Its [parent](../../packages/legacy/web/app/components/transcript/Frame.vue#L254) passes only the notice. The separate turn footer has its own retry listener.

- [x] **Retry now** — Retry uses the prompt preceding the notice, including attachments, and prevents duplicate clicks.
- [x] **Switch model** — Error notices open the composer model picker. Both actions have transcript regression tests.

## Actions that silently stop for specific inputs

- [x] **Retry after an attachment-only prompt** — Retry reads all inline or object-backed attachments before sending, including messages without typed text. A client change invalidates pending reads. Covered by transcript tests.
- [x] **Read aloud with no spoken text** — The footer disables playback with an explanation when speech cleanup leaves an empty string. Covered by the transcript test for image-only answers.
- [x] **Read aloud without browser speech support** — When no browser voice exists, the footer checks the configured provider and explains unavailable playback. Covered by speech tests.

## Misleading success

- [x] **Copy on an attachment-only user message** — Queued and delivered messages disable Copy with a reason when the text is blank. Covered by message action tests.

- [x] **Unconfirmed diff comment or reply** — Keep drafts per session until acknowledged, reconcile client IDs with history and allow manual retry using the same ID.

## Placeholder data

- [x] **Generated process ID for a running task** — Running commands now expose the executing host’s PID in TaskStarted and ListTasks. The pane omits it for monitors and older clients. Covered by server and [task pane tests](../../packages/legacy/web/test/tasksActivity.test.ts).

## Destructive actions without confirmation

- [x] **One-click deletion of an additional API key** — The existing credentials dialog requires the key label or hint. Verified in providerKeys.test.ts.

- [x] **Remove a shared code hosting connection** — Require the display name or base URL before removing the shared connection.
- [x] **Remove a global speech provider key** — Require the provider name and explain server-wide impact.
- [x] **Delete a local speech model** — Require the installed model name before deletion.

## Related behavior across clients and services

- [x] **Stale VS Code review count** — A new selection clears the old count immediately. Failed reads show Changes unavailable and ignore late reads. Verified in extension unit tests and the IDE build.
- [ ] **Unknown SDK messages** — Desktop release compatibility is now checked separately. The headless TypeScript SDK still forwards unknown message types. Decide whether to change its event API independently.
- [x] **Merged board stages** — An occupied stage cannot be removed. The editor disables removal and the server rejects the entire transaction if any omitted stage still has issues. Covered by board UI and server integration tests.

## Pending interaction decisions

- [x] **Attachments on a remote host** — Read files before queuing, ask the host to defer the first turn and deliver through the normal session channel with a stable ID. Keep the form open until delivery.
- [x] **Worktree retry** — Keep the draft on creation failure and offer an explicit in-place action. Reading attachments never changes checkout and navigation retries use the existing session.
- [x] **Testing edited credentials** — Clear typed credentials on address edits and require a fresh secret before testing or saving. Borrowed, OAuth and VCS sign-ins require a separate connection for a changed address.
- [x] **Web sign-out failure** — HTTP and network failures leave the console open with an alert and a retry action. Covered by webConsole.test.ts.
- [x] **Interrupted desktop server switch** — Failed logout cancels the pending automatic sign-in and restores the previous address unless another target has superseded it. Covered by account.session.test.ts.
- [ ] **Plugin action during navigation** — Start a plugin update and select a different item in [Extensions](../../packages/legacy/web/app/composables/extensions/usePluginActions.ts). Completion can reopen the previous item with its status message. Decide where to display completion after navigation.
- [ ] **Pending mention lookup** — The [composer](../../packages/legacy/web/app/components/composer/Box.vue) clears stale choices. Enter can submit raw text before the first matching suggestion arrives. Decide whether to defer submission while waiting for a response.
- [ ] **Editor text and stored drafts** — An editor append can arrive before the [composer](../../packages/legacy/web/app/components/composer/Frame.vue) restores a saved draft. Restoration can replace the incoming text. Decide how to combine them and position the cursor.
- [ ] **Restoring queued messages** — Type a new draft and then edit or restore a queued message. The [composer](../../packages/legacy/web/app/components/composer/Frame.vue) replaces the typed text and appends the recovered files. Decide whether to merge, replace or preserve the current draft separately.
- [ ] **Rejected effort changes** — If the transport rejects [setEffort](../../packages/legacy/web/app/lib/session/options.ts), the local selection and session metadata retain the requested value. Decide whether to roll back or offer a retry.
- [ ] **Estimate input** — [Balance](../../packages/legacy/web/app/components/settings/models/Balance.vue) converts a nonempty amount with Number. Define how to handle negative values, decimal commas and nonfinite results before changing validation.
- [x] **Desktop startup after a connection failure** — Only a ready session store starts the client monitor and consumes desktop links. Show connection errors on the sign-in screen.
- [x] **Deep links after remount** — Each desktop root releases its listener and discards late registrations. New links wait in the shell until the next ready root.
- [ ] **Plan feedback on rejection** — [Plan](../../packages/legacy/web/app/components/transcript/request/Plan.vue) clears typed changes before the reply completes. Decide how to retain or restore feedback if the request fails and how [permission replies](../../packages/legacy/web/app/components/transcript/request/Permission.vue) should expose retry.
- [ ] **Inline command follow-up** — [Code blocks](../../packages/legacy/web/app/components/prose/ProsePre.vue) describe an agent reply after Run. [Commands](../../packages/legacy/web/app/lib/session/commands.ts) record the inline result identity but do not send a follow-up message. Confirm whether the server owns any follow-up or the user should send it manually.
- [ ] **Company sign-in status** — [Tracker and knowledge authorization](../../packages/legacy/web/app/composables/settings/useConnectionAuthorization.ts) can return no device flow ID. The row can keep showing its waiting message until refreshed. Decide what should indicate completion.
- [ ] **Code host sign-in timeout** — After five minutes [authorization](../../packages/legacy/web/app/composables/settings/useConnectionAuthorization.ts) silently refreshes the account list. Decide whether a timed-out sign-in needs an explicit retry message.
- [ ] **Refused session deletion** — [History](../../packages/legacy/web/app/lib/session/history.ts) restores the row on rejection, after detaching direct children and clearing the active selection. Decide which relationships and selection to restore after a partial failure.
- [ ] **Actions without a working folder** — A local [session menu](../../packages/legacy/web/app/components/session/Menu.vue) can offer Copy path or Show in Finder with an empty working directory. Decide whether to hide these actions as the Chats group does.
- [ ] **Profile sign-out feedback** — If [profile sign-out](../../packages/legacy/web/app/components/settings/account/Profile.vue) rejects, the profile lacks the account menu's failure notification. Decide where to report the failure and how to offer another attempt.
- [ ] **Changing workspace during pull request editing** — If the [dialog](../../packages/legacy/web/app/composables/review/usePullRequest.ts) survives a session or connection change, the edited proposal can belong to the previous repository. Decide when to close, retain edits or explicitly request a fresh proposal.
- [ ] **Creation completed on a previous server** — [Creation](../../packages/legacy/web/app/lib/session/creation.ts) rejects a late result after the client changes. The previous server may already have created the session. Decide how to find it before a user retries.
- [ ] **Issue context after launch** — [Launch](../../packages/legacy/web/app/composables/session/useSessionLaunch.ts) clears the issue query for local creation. Host and machine launches retain it. Decide which destinations should link the issue and when to clear it.
- [ ] **Refused device preferences** — A failed [save](../../packages/legacy/web/app/lib/session/preferences.ts) can leave an optimistic value visible. Only remote starts have a targeted rollback. Decide which edits to keep for a retry and how to indicate unsaved settings.
- [x] **Unsaved bot token on server change** — Remote controls remount per connection. Added a regression test proving the token is discarded.
- [ ] **Uncertain rewind outcome** — [Rewind](../../packages/legacy/web/app/lib/session/turnActions.ts) can retry conversation-only after a network failure on the original client. Decide how to distinguish missing checkpoints from an unconfirmed first operation.
- [ ] **Change folder during a turn** — [Files](../../packages/legacy/web/app/components/files/Pane.vue) checks for an outstanding folder change while the [Details](../../packages/legacy/web/app/components/details/Pane.vue) menu also checks for a busy turn. Decide whether recovery should remain available during work.
- [ ] **Armed deletion in issue editors** — [Editor](../../packages/legacy/web/app/components/issues/Editor.vue) retains the second-click confirmation after a failure or intervening edits. Decide when to reset it and whether to require the name.
- [ ] **Connection credentials on a server switch** — A [catalog](../../packages/legacy/web/app/components/settings/connections/Catalog.vue) draft can remain visible if both servers offer the same provider. Decide whether to discard, prompt or retain drafts per server.
- [ ] **Unknown agent context limit** — [Frame](../../packages/legacy/web/app/components/composer/Frame.vue) can estimate capacity from the model or 200,000 tokens. [Footer](../../packages/legacy/web/app/components/composer/Footer.vue) treats missing agent capacity as unknown. Decide when to show an estimated warning.
- [ ] **Device reply unavailable** — [Device actions](../../packages/legacy/web/app/stores/device.store.ts) can complete silently without a connected client or supported review operation. Decide how to report the missing capability and when to allow retry.
- [ ] **Unconfirmed plan and permission replies** — [Plan](../../packages/legacy/web/app/components/transcript/request/Plan.vue) clears feedback immediately. It and [Permission](../../packages/legacy/web/app/components/transcript/request/Permission.vue) allow another action before the result arrives. Decide how to retain feedback and handle unconfirmed replies.
- [ ] **Overlapping provider settings** — [Provider preferences](../../packages/legacy/web/app/lib/providers/settings.ts) ignore previous connections. On the same connection simultaneous personal and administrative edits may settle out of order. Decide whether to queue these edits or reconcile individual fields.
- [x] **Only me export scope** — Use the current account profile, refreshed when missing. No export is requested without a verified ID.
- [ ] **Role deletion retry** — After a refused deletion, [Roles](../../packages/legacy/web/app/components/settings/users/Roles.vue) keeps confirmation armed. Decide whether the next click should retry immediately or require confirmation again.
- [ ] **Provider test after editing** — Change the address or key while a [connection test](../../packages/legacy/web/app/composables/settings/useProviderCard.ts) runs. Should the editor clear stale results or lock the tested fields?
- [ ] **Policy edits during save** — The [policy form](../../packages/legacy/web/app/composables/settings/usePolicyForm.ts) replaces the draft with the response. Decide whether to disable editing during a save or preserve subsequent changes.
- [ ] **Server change during import** — An [import](../../packages/legacy/web/app/composables/forms/useImportRun.ts) can keep reporting progress from the previous client. Choose whether to label the original server, detach or cancel.
- [ ] **Speech downloads on close** — A download started in [speech settings](../../packages/legacy/web/app/components/settings/speech/Kind.vue) can continue after closing the section. The mock cancels the installation loop when unsubscribing and can leave the downloading flag set. Decide how to restore progress when reopening before changing cancellation behavior.
- [ ] **Lost registration reply** — If [machine registration](../../packages/legacy/web/app/composables/hosts/useHostSettings.ts) succeeds but the token response is lost, should the user recover the existing entry or explicitly replace it before retrying?
- [ ] **Account and machine state on reconnect** — Profile devices reload on server change. Decide how to handle unfinished display name edits and [machine tokens](../../packages/legacy/web/app/components/settings/hosts/Frame.vue) on reconnect.
- [ ] **Managed names** — The profile allows editing a display name described as managed by SSO or SCIM. Should the identity provider own that field?
- [ ] **Switching SSO providers** — Close the [SSO editor](../../packages/legacy/web/app/components/settings/identity/Sso.vue) or select another provider during a test or save. Decide whether to keep the editor open or report the result against the original provider separately.
- [x] **Image model removal** — Require the model name for personal and shared models. Explain the scope in the dialog.
- [ ] **Legacy admin fallback** — When both permission discovery and the legacy admin check fail, [access](../../packages/legacy/web/app/stores/access.store.ts) uses the account role to display controls. Decide which failures should keep compatibility mode and which should show unavailable access.
- [ ] **Group membership edits** — [Groups](../../packages/legacy/web/app/components/settings/users/Groups.vue) sends the entire member list per click. Two quick changes can overwrite one another. Choose between queuing changes and locking the current group until refresh.
- [ ] **Cancelled GitLab setup** — Reopening [code host setup](../../packages/legacy/web/app/components/settings/connections/CodeHosts.vue) after cancelling can restore the OAuth secret, token and webhook secret. Decide which fields to clear on cancellation or when switching servers with the editor still mounted.
- [ ] **Concurrent MFA policy changes** — [SSO](../../packages/legacy/web/app/components/settings/identity/Sso.vue) saves full policy snapshots. One failure or late response can overwrite a later toggle. Decide whether to queue changes or lock the group during submission.
- [ ] **Removed plugin details** — After a mutation the [plugin sheet](../../packages/legacy/web/app/composables/extensions/usePluginActions.ts) refreshes separately from the catalog. If the plugin disappears the old sheet can remain open. Choose whether to close it or show an unavailable state.
- [ ] **Opening disabled schedules** — The [schedule store](../../packages/legacy/web/app/stores/schedule.store.ts) enables scheduling on the first visit per connection when disabled. Decide whether visiting this page should require explicit activation.
- [ ] **Usage user picker** — [Usage](../../packages/legacy/web/app/components/settings/account/Usage.vue) initially offers users active in the last 90 days. Choosing Everyone replaces the options with users in the selected range. Decide whether the directory should remain stable across range changes.
- [ ] **Runner configuration during polling** — [Runner drafts](../../packages/legacy/web/app/composables/hosts/useRunnerDirectory.ts) now drop removed IDs and preserve edits to listed machines. Decide how to surface concurrent administrator edits and handle identical IDs across servers.
- [ ] **Authenticator secrets after switching actions** — [MFA](../../packages/legacy/web/app/components/settings/account/Mfa.vue) can keep recovery codes visible after deactivation and retain typed codes when switching between replacement and deactivation. Decide when to clear each value.
- [ ] **Multiple aliases for a provider model** — The [model switch](../../packages/legacy/web/app/components/settings/models/Card.vue) removes the first enabled alias for the upstream ID, including when another alias is selected. Decide whether the action should target one specific alias or all of them.
- [x] **Refused manual model addition** — The model editor retains failed identifiers and edits made during submission. See [provider model tests](../../packages/legacy/web/test/settings/providerModels.test.ts).
- [ ] **Remote defaults during unrelated saves** — [Remote](../../packages/legacy/web/app/components/settings/hosts/Remote.vue) now preserves the local destination when chat identities refresh. Decide how to surface a conflicting default changed by another client.
- [x] **ACP agent removal** — Require the installed agent name and keep the action locked during changes.
- [ ] **Preview during narration** — [Speech](../../packages/legacy/web/app/components/settings/speech/Kind.vue) uses separate audio for some previews and shares the browser speech engine for others. Decide whether to interrupt active reading or disable preview while reading.
- [ ] **Hook list after saving** — [Hooks](../../packages/legacy/web/app/components/settings/sessions/Hooks.vue) can roll back a saved toggle when the subsequent list refresh fails. Decide whether to retain the confirmed preference and offer a separate retry.
- [ ] **Rapid sandbox changes** — [Sandbox](../../packages/legacy/web/app/components/settings/sessions/Sandbox.vue) saves complete snapshots. Concurrent changes can overwrite each other. Choose between queuing edits or locking the group while saving.
- [ ] **Audit export on server change** — [Audit](../../packages/legacy/web/app/components/settings/audit/Frame.vue) can finish a CSV download after switching servers. Decide whether to discard it or include the original server in the download name.
- [ ] **Import consent after changing the source** — [Source](../../packages/legacy/web/app/components/settings/import/Source.vue) can retain Include secrets after a folder change hides the control. [Claude](../../packages/legacy/web/app/components/settings/import/Claude.vue) retains the choice after deselecting settings and MCP. Decide when a new scan or selection requires fresh consent.
- [ ] **Server release recommendations** — [About](../../packages/legacy/web/app/components/settings/about/Frame.vue) compares the server to the latest stable release. Desktop updates follow a managed channel and version cap. Decide whether those limits should apply to server recommendations too.
- [ ] **Unsaved group limits** — [Groups](../../packages/legacy/web/app/components/settings/users/Groups.vue) refreshes all quota drafts after changing a group or role. Choose whether to preserve dirty fields or confirm their replacement.
- [ ] **Price input constraints** — [Model pricing](../../packages/legacy/web/app/composables/settings/useModelPricing.ts) converts nonblank text with Number. Decide which negative or non-finite values to reject locally and which error to display. Preserve zero prices, omitted cache prices and explicit clearing. Image pricing currently converts invalid input to zero on edits and omits it on creation.
- [ ] **First side chat draft** — [Side chat](../../packages/legacy/web/app/components/sideChat/Pane.vue) can hide text typed before choosing the first model or effort. Decide when a new tab should inherit that text, including when opened from a quote.
- [x] **Account menu after a server switch** — The [menu](../../packages/legacy/web/app/components/account/Menu.vue) reloads on connection version changes. A late response cannot replace the new profile or an open draft.
- [ ] **Artifact edits during navigation** — [Viewer](../../packages/legacy/web/app/components/artifacts/Viewer.vue) ignores late responses after selection changes. Decide where to show completion for the previous item and whether switching versions should reset deletion confirmation.
- [ ] **Socket creation failure** — If the [WebSocket constructor](../../packages/legacy/web/modules/rpc/runtime/socket.ts) throws synchronously, connection setup can stay pending. Decide which failures should retry and which should immediately surface a connection error.
- [ ] **Cloud checkout after a machine selection** — [Hosted session settings](../../packages/legacy/web/app/composables/session/useSessionHost.ts) keep the freshClone flag when switching to Cloud, where the full-copy toggle is hidden. Decide whether to reset the flag or expose the choice.
- [x] **Removing a saved SSH host** — After name confirmation and successful deletion, the local service disconnects the active tunnel and the window reopens locally. Failures preserve the selection.
- [ ] **Browser context for one-time links** — Decide which browser should receive [SSO tests](../../packages/legacy/web/app/components/settings/identity/Sso.vue) and [Telegram links](../../packages/legacy/web/app/components/settings/hosts/Remote.vue). A desktop handoff may select a different signed-in identity.
- [ ] **Automatic compaction warning** — The [composer](../../packages/legacy/web/app/components/composer/Frame.vue) mentions 95% even when preferences choose a different threshold or disable automatic compaction. Decide how to describe the effective policy when the threshold is unavailable.
- [ ] **Memory edits while disconnected** — [Memory settings](../../packages/legacy/web/app/components/settings/sessions/Memory.vue) can close an editor when the [store](../../packages/legacy/web/app/stores/memory.store.ts) skips a save or deletion without a transport. Decide whether to retain the draft until the original server reconnects or block editing while offline.
- [ ] **Installation after leaving a listing** — Decide where to show installation results if the user has already closed or changed the extension detail panel.
- [ ] **Import sources after switching connections** — Keep [Import settings](../../packages/legacy/web/app/components/settings/import/Frame.vue) mounted while switching hosts. The catalog now refreshes and ignores late replies. Decide whether an open source editor should retain its draft, close, or require confirmation before using the new host. Cover an import already in progress separately.
- [x] **Import folder dialog** — Changing paths or connections retires pending picker results.
- [ ] **Closing an attachment during export** — The editor can close while canvas export is pending. Decide whether to wait for completion or discard the result.
- [ ] **Board sharing after a project switch** — Turn on Shared in a project you manage. Select a project where the [issue frame](../../packages/legacy/web/app/components/issues/Frame.vue) hides the toggle. The [creation command](../../packages/legacy/web/app/composables/issues/useIssueCreation.ts) still receives the earlier sharing choice. Decide whether to reset the choice, retain a draft per project or require an explicit choice before creating the board.
- [ ] **Changing issue projects** — The previous board and edit controls can remain available while the new board list loads or if it fails. Decide how to represent the transition and whether to preserve edits.
- [x] **Switching servers during usage export** — Invalidate the account lookup and discard downloads if the active connection changes.
- [ ] **LDAP edits during checks and saves** — The last check can remain visible for another login or URL. A successful save can replace newer edits, including sensitive input. Decide when to clear test results and how to handle bind passwords typed after submission.
- [x] **Restoring SSH after a failed tunnel lookup** — Missing, timed-out and failed tunnel checks mark the connection lost. Startup blocks local session initialization until explicit reconnect or return to this computer. Covered by ssh.store.test.ts.
- [x] **Search results during typing** — Editing the query retires previous hits before the debounce delay.
- [ ] **Failed search sources** — A failed source can look empty. Should the palette expose per-source errors and retries?

- [ ] **Managed desktop server** — The [sign-in form](../../packages/legacy/web/app/components/desktop/SignIn.vue) allows manual input while waiting for machine configuration. Decide whether to wait for the configured address and how to support older shells that lack this operation.
- [ ] **Environment recovery** — The [environment editor](../../packages/legacy/web/app/composables/environment/useEnvironmentForm.ts) isolates each connection. Decide whether to offer recovery of unsaved variables when returning to the same workspace.
- [ ] **Saved issue views** — The [list controls](../../packages/legacy/web/app/composables/issues/useIssueList.ts) display one label, one priority and the current user. Decide how to represent richer filters received from other clients and whether removal should require confirmation.
- [ ] **Issue drafts after reconnect** — The [session draft](../../packages/legacy/web/app/composables/session/useSessionDraft.ts) keeps prompt and folder edits and drops the previous server's branch and backlink. Decide whether to offer a fresh issue lookup.
- [ ] **Extension drafts on reconnect** — The [catalog](../../packages/legacy/web/app/components/extensions/Page.vue) keeps the selected path and open forms when the connection changes. Decide whether to prompt before clearing them.
- [ ] **Plugin status colors** — Compare a broken plugin or one changed on disk in the installed list and the [detail sheet](../../packages/legacy/web/app/components/extensions/Detail.vue). The list uses the error color and the sheet uses the warning color. Decide which severity applies to each state.
- [ ] **Rewind before a tool starts** — A tool-only message has no transcript position before its first call starts. [Assistant messages](../../packages/legacy/web/app/lib/session/transcript/assistant.ts) keep this unpositioned owner on rewind. Confirm whether the protocol allows that sequence before adding a position marker.
- [ ] **Generated passwords** — [Account actions](../../packages/legacy/web/app/composables/users/useUserActions.ts) have room for one revealed credential. Decide whether to require dismissal before generating another password.
- [x] **Telegram editor** — Clear unsaved tokens on cancel and require a typed bot or team name before disconnecting personal and shared chat apps.
- [ ] **Attachment edits during export** — [Attachment preview](../../packages/legacy/web/app/components/composer/AttachmentPreview.vue) allows further drawing and dismissal during encoding. Decide whether to lock editing or discard an outdated export.
- [x] **Schedule removal and webhook rotation** — Require the schedule name for deletion and replacing the webhook. Warn that the previous address immediately stops working. Discard confirmations on connection changes.
- [ ] **Device decisions before session metadata** — [Device requests](../../packages/legacy/web/app/composables/transcript/useDeviceRequest.ts) currently treat a missing remote flag as local. Decide whether to defer decisions until the session location is known.
- [ ] **New session shortcut** — [Cmd+N](../../packages/legacy/web/app/composables/accessibility/useShortcuts.ts) preserves the current route query, including issue and fork parameters. Sidebar and search start a fresh query. Decide which context should carry over.
- [ ] **Remote preview errors** — [Sent file previews](../../packages/legacy/web/app/composables/files/useSentFilePreview.ts) show a size warning for any remote read failure. Decide how to distinguish connection failures from files that exceed the limit.
- [ ] **IDE target labels** — [Tool calls](../../packages/legacy/web/app/components/transcript/tool/Call.vue) use the editor tooltip for terminal and URL targets that open in panes. Decide whether the label should follow the resolved destination.
- [ ] **Side chat on close** — Closing the [pane](../../packages/legacy/web/app/composables/sidechat/useSideChat.ts) retires navigation callbacks. Decide whether closing should also stop an ongoing answer.
- [ ] **Unsaved line reviews** — Opening another line replaces the current [comment draft](../../packages/legacy/web/app/composables/review/useDiffComments.ts). Collapsing or virtualizing the file can discard local comments in progress and unsent replies. Decide whether to retain them per file.
- [ ] **Issue comment deletion** — [Issue details](../../packages/legacy/web/app/components/issues/Detail.vue) offers immediate comment deletion even on a read-only board. Confirm which permissions depend on authorship and when to ask for confirmation.
- [x] **Browser addresses with ports** — Follow Go browser.NormalizeURL for host ports. Local names and IP addresses use HTTP. Other bare hosts use HTTPS. Explicit protocols stay intact.

## Delivery and recovery

- [ ] **Multiple failed submissions** — The composer offers one retry slot. Should it keep all failures and recover attachments when a reconnect interrupts file reads?
- [ ] **Missing artifact previews** — A version gets one screenshot attempt per connection. Should an unavailable screenshot expose a manual retry?
- [ ] **Skill removal without a handler** — For a removable skill with neither a command nor an external target, the list hides removal and the sheet shows an inert Remove. Which action should be available?

## Settings and editor state

- [ ] **Removed image providers** — Models from multiple removed providers share the first provider’s heading. Decide whether to separate them or give them one common label.
- [ ] **Effective update channel** — The effective policy summary omits an administrator-selected release channel. Should it appear alongside the enforced restrictions?
- [ ] **User creation after losing write access** — The form hides while read access remains and reappears with its draft when write access returns. Should credentials be erased on temporary permission loss?
- [ ] **Schedule edits during save** — Editing and dismissal remain possible while saving. Success closes the editor and discards later changes. Should the form lock or retain those edits against the saved schedule?
- [x] **MCP removal** — Both the connector table and the detail sheet require the connector name. Regression tests cover wrong and matching input on both surfaces.

- [ ] **Files after a working directory change** — Tabs remain open if the session changes roots. Decide whether to close files outside the new root or keep them visible with a read error.
- [ ] **Web result icons** — Transcript results automatically load favicons from external sites. Decide whether external requests should require opt-in.
- [ ] **Project links without management access** — The editor hides sharing fields but still calls updateProject and setShares before binding a folder. Decide whether local folder changes should bypass project updates.
- [ ] **Inherited project links** — Unlink removes only a direct folder binding. Decide whether an inherited binding should offer navigation to the parent or a local override.
- [ ] **Unsaved knowledge documents** — Choosing another document or pressing Add can replace the current draft. Decide when to confirm or preserve edits.
- [ ] **Active imported theme** — Removing the selected imported theme resets the choice immediately. Decide whether to request confirmation.
- [x] **Local model removal** — Require the endpoint or Ollama model name before deletion.
- [ ] **Concurrent group memberships** — Each membership edit submits a complete list. Concurrent edits may overwrite each other. Decide whether to queue edits or disable other changes until the write completes.

## Follow-up requests · 19 December 2026

- [x] **Application-wide file drop** — The active composer accepts files across the window, retains the original indicator and ignores internal text and card drags. Covered by composer tests.
- [x] **Artifacts panel width** — The desktop catalog and browser share a resize handle with persistent widths. Narrow web layouts keep the overlay. Covered by the artifact page tests.
- [x] **Embedded browser scrolling** — The browser socket combines queued wheel distances while Chromium is busy. It dispatches the first event immediately and separates clicks, positions and modifier changes. The surface updates reactive dimensions only on size changes and converts line and page input to CSS pixels. Covered by TestWheelBacklogPreservesInputOrder and browserSurface.test.ts. The live Chromium socket test checks the full distance of a 32-event burst.
- [x] **SSH host selection** — The creation page owns the connection dialog after the environment menu closes. Saved names also open that dialog in Settings. Verified with session menu and host registration tests.
- [x] **Desktop compatibility** — Release CI requires a version entry. The desktop shell checks the server minimum before sign-in and when reopening an account, offering Update and Disconnect. Older servers and the 1.0.2 entry allow all versions.
- [x] **SSH connection retry** — A failed tunnel after key confirmation shows the original failure and hides expired codes. Retry repeats host verification before login.
- [x] **SSH client reuse** — Compare the installed release with the expected user agent for the remote platform. Covered by the tunnel integration test.

## Background tasks and context · 19 December 2026

- [x] **Background UTF-8** — Preserve split code points at read boundaries and normalize malformed bytes before publishing text. Regression tests exercise both cases. The persisted sample contained no explicit UTF-8 serialization errors, so their production frequency is unknown.
- [x] **Incoming messages during TaskOutput** — Release a blocking read after the normal delivery grace period or immediately for urgent delivery. Keep the background process running and preserve the next read offset.
- [x] **TaskOutput context** — Omit redundant continuation hints and duplicate matched lines. Structured results retain offsets and matching text.

The 72-hour sample ending at 14:46 UTC on 19 December covered 29 session IDs, including subagents. Of 3,569 tool results, 153 were marked as errors. These include read-only permission refusals, image service failures and two interrupted TaskOutput calls.

Read and Bash contributed 7,672,508 and 3,905,846 of 14,097,294 text characters respectively. Repeated identical Read results accounted for only 7,355 characters. For larger savings, prioritize narrower line ranges and targeted command output. Replaying the text shortening rules on 94 TaskOutput replies suggests a saving of 4,779 of 145,746 characters (3.3% of those replies). This estimate excludes structured payloads and does not measure billed tokens.
- [x] **SSH reconnection** — The lost connection bar reopens the same verification and sign-in dialog, including the remote device approval code. Covered by sshConnectModal.test.ts.
