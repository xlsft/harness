# UI actions and related product decisions

Reviewed on 15 December 2026. This list tracks open questions from the Nuxt UI and TypeScript review. The review traced controls in `packages/ui/app/components` and `packages/ui/app/pages` through their callers, events and handlers. The steps below are reproduction instructions based on source inspection. They have not been run in a browser.

The UI entries cover enabled controls reachable through the application. Disabled previews, already selected choices and unused component variants are excluded. Check off each entry after verifying the affected path.

## Missing handlers

- [ ] **Send output to chat** — In a session with background tasks enabled, open **More tools → Background tasks**. Expand a running task with output and click **Send output to chat**. The [task button](../../packages/ui/app/components/tasks/Pane.vue#L203) has no click handler. The draft and transcript stay unchanged. The choice between inserting a draft and sending immediately is still open.
- [ ] **Fork to continue** — Open a local session that has [ended](../../packages/ui/app/lib/session/reducer.ts#L1170). Click **Fork to continue** in the banner replacing the composer. The [button](../../packages/ui/app/components/composer/Frame.vue) has no click handler. No fork is created.
- [ ] **Outputs file names** — Open a session where a Write, Edit, NotebookEdit or DocumentEdit tool recorded a [file path](../../packages/ui/app/components/details/Pane.vue#L46). Open **Session details → Outputs** and select a filename. The [link](../../packages/ui/app/components/details/Pane.vue#L275) points to `#` with no file action. It can change the page fragment without opening the file.
- [ ] **User attachment chips** — Send a PDF or text file. Click its chip on the user message in the transcript. [User messages](../../packages/ui/app/components/transcript/message/User.vue#L110) render these attachments as [file links](../../packages/ui/app/components/transcript/message/Media.vue#L39) pointing to `#`. The chip never uses the attachment URL or object to open or download it. Image thumbnails have a separate viewer.

## Error notice actions

Open a transcript with an [error-level notice](../../packages/ui/app/lib/session/reducer.ts#L918). The mock session [Referral bonus regression](../../packages/ui/modules/rpc/runtime/scenario.ts#L59) includes a [provider overload notice](../../packages/ui/modules/rpc/runtime/scenario.ts#L313). Use the buttons inside that notice. Its [parent](../../packages/ui/app/components/transcript/Frame.vue#L351) passes only the notice. The separate turn footer has its own retry listener.

- [ ] **Retry now** — Click the [notice button](../../packages/ui/app/components/transcript/session/Event.vue#L99). It emits `retry` without a listener. No retry starts.
- [ ] **Switch model** — Click the [adjacent button](../../packages/ui/app/components/transcript/session/Event.vue#L105). It emits `switchModel` without a listener. No model picker opens and the model stays unchanged.

## Actions that silently stop for specific inputs

- [ ] **Retry after an attachment-only prompt** — In an existing session, send just a PDF or image with an empty text field. After the turn finishes, click **Retry** in the turn footer. The [composer](../../packages/ui/app/components/composer/Frame.vue) accepts the original message. The [transcript](../../packages/ui/app/lib/session/reducer.ts#L382) keeps attachments separate from typed text. [Retry](../../packages/ui/app/components/transcript/Frame.vue#L84) forwards only the empty text, so [send](../../packages/ui/app/lib/session/outbox.ts) returns before dispatch.
- [ ] **Read aloud with no spoken text** — Find a completed, non-interrupted turn whose answer contains only a Markdown image. With playback idle, click [Read aloud](../../packages/ui/app/components/transcript/session/Event.vue#L198). [Speech cleanup](../../packages/ui/app/lib/speech/speakable.ts#L7) strips the image and [playback](../../packages/ui/app/composables/speech/useReadAloud.ts#L60) exits without audio or feedback.
- [ ] **Read aloud without browser speech support** — Use a browser without `window.speechSynthesis` and an account with [no text-to-speech provider configured](../../packages/ui/app/composables/speech/useReadAloud.ts#L70). On a completed turn with ordinary text, click **Read aloud**. The [browser fallback](../../packages/ui/app/composables/speech/useReadAloud.ts#L48) returns silently while the control remains enabled.

## Misleading success

- [ ] **Copy on an attachment-only user message** — Use a disposable clipboard value for this check. Send a PDF or image without typed text, hover over the user message and click **Copy**. With clipboard writes allowed, the [message action](../../packages/ui/app/components/transcript/Frame.vue#L245) passes the empty text to the [copy handler](../../packages/ui/app/components/transcript/Frame.vue#L56). It writes an empty string over the clipboard and reports **Message copied**. No attachment is copied.

- [ ] **Unconfirmed diff comment or reply** — In a test session, interrupt the connection immediately after submitting a diff comment or reply. The [review model](../../packages/ui/app/composables/review/useDiffReview.ts) marks comments as sent and appends replies before the send completes. If the request rejects, the local thread can appear sent without a matching message in the transcript. Check the transcript again after reconnecting. A failed request can still have reached the server, so resending may duplicate the message. Recovery behavior is pending product review.

## Placeholder data

- [ ] **Generated process ID for a running task** — Open **More tools → Background tasks** and inspect the metadata of a running task. The [task panel](../../packages/ui/app/components/tasks/Pane.vue) displays a [synthetic number](../../packages/ui/app/lib/fixtures/tasks.ts) because the task contract has no process ID. It does not identify a real process and must not be used to manage one. The display is unchanged pending product review.

## Destructive actions without confirmation

- [ ] **One-click deletion of an additional API key** — In provider settings, open an editable provider with a disposable additional key. Click **Delete** beside that key. The [credentials editor](../../packages/ui/app/components/settings/models/Credentials.vue#L61) immediately requests deletion without asking the user to confirm the selected key. Keep the current behavior pending product review.

- [ ] **Remove a shared code hosting connection** — As an administrator, open **Settings → Code hosting** on a test server. The [Remove action](../../packages/ui/app/components/settings/connections/CodeHosts.vue) requests deletion of a global connection on the first click. Decide whether to require its name before removal.
- [ ] **Remove a global speech provider key** — In **Settings → Speech**, an administrator can [clear a configured provider key](../../packages/ui/app/components/settings/speech/Kind.vue) in one click. Decide whether to confirm the provider name first.
- [ ] **Delete a local speech model** — In **Settings → Speech**, the [Delete action](../../packages/ui/app/components/settings/speech/Kind.vue) removes an installed model without confirmation. Decide whether this local operation should require a second step.

## Related behavior across clients and services

- [ ] **Stale VS Code review count** — Select a session with changes and switch to another while its diff request fails. The [review status](../../packages/vscode/src/editor/session.status.ts) can retain the previous count while the command targets the new session. Decide whether to hide the count or indicate that changes are unavailable.
- [ ] **Unknown SDK messages** — The [headless protocol](../protocol/headless.md) tells readers to skip unknown message types. The [TypeScript session](../../packages/sdk-ts/src/session.ts) forwards any object with a string type. Decide how to expose new message types to existing SDK consumers before changing delivery.
- [ ] **Merged board stages** — Remove two stages with one card each in a single board edit. The [board service](../../packages/core/src/services/boards.ts) can assign both cards the same position in the first remaining stage. Decide how to order cards from different source stages before changing persisted ordering.

## Pending interaction decisions

- [ ] **Attachments on a remote host** — In [New session](../../packages/ui/app/components/session/Create.vue), choose a remote host and attach a file. The host branch passes text before attachment reading starts. Decide how to support files and attachment-only prompts on this path.
- [ ] **Worktree retry** — [New session](../../packages/ui/app/components/session/Create.vue) offers a retry in the main checkout for failures throughout creation, including attachment reads and navigation after a session exists. Decide when to offer a retry and how to reopen a created session.
- [ ] **Testing edited credentials** — Change the address of a saved tracker or knowledge connection and leave the secret blank. The [test action](../../packages/ui/app/components/settings/connections/Form.vue) sends the saved ID. Decide how to distinguish a test of saved settings from a draft and when a new secret is required.
- [ ] **Web sign-out failure** — The [web adapter](../../packages/ui/modules/platform/web.ts) redirects after an HTTP error response. A rejected network request has no visible recovery action. Decide how to report a session that may still be active.
- [ ] **Interrupted desktop server switch** — Choose a different server in the [account menu](../../packages/ui/app/components/account/Menu.vue) and let logout fail. The automatic sign-in target can survive until a later logout. Decide when to clear this pending intent.
- [ ] **Plugin action during navigation** — Start a plugin update and select a different item in [Extensions](../../packages/ui/app/composables/extensions/usePluginActions.ts). Completion can reopen the previous item with its status message. Decide where to display completion after navigation.
- [ ] **Pending mention lookup** — Edit an @ query in the [message box](../../packages/ui/app/components/composer/Box.vue) while results are slow. Tab or Enter can still select an earlier suggestion. Decide whether old suggestions should stay actionable during the request.
- [ ] **Editor text and stored drafts** — An editor append can arrive before the [composer](../../packages/ui/app/components/composer/Frame.vue) restores a saved draft. Restoration can replace the incoming text. Decide how to combine them and position the cursor.
- [ ] **Restoring queued messages** — Type a new draft and then edit or restore a queued message. The [composer](../../packages/ui/app/components/composer/Frame.vue) replaces the typed text and appends the recovered files. Decide whether to merge, replace or preserve the current draft separately.
- [ ] **Rejected effort changes** — If the transport rejects [setEffort](../../packages/ui/app/lib/session/options.ts), the local selection and session metadata retain the requested value. Decide whether to roll back or offer a retry.
- [ ] **Estimate input** — [Balance](../../packages/ui/app/components/settings/models/Balance.vue) converts a nonempty amount with Number. Define how to handle negative values, decimal commas and nonfinite results before changing validation.
- [ ] **Desktop startup after a connection failure** — The [startup sequence](../../packages/ui/app/composables/platform/useDesktopStartup.ts) starts monitoring and deep links when connect resolves, even if the store is still unready. Decide whether links should wait for recovery.
- [ ] **Deep links after remount** — [Desktop links](../../packages/ui/app/composables/navigation/useDeepLinks.ts) register once per page load. A root remount retains the original listener. Decide whether links should queue while the application is unmounted.
- [ ] **Plan feedback on rejection** — [Plan](../../packages/ui/app/components/transcript/request/Plan.vue) clears typed changes before the reply completes. Decide how to retain or restore feedback if the request fails and how [permission replies](../../packages/ui/app/components/transcript/request/Permission.vue) should expose retry.
- [ ] **Inline command follow-up** — [Code blocks](../../packages/ui/app/components/prose/ProsePre.vue) describe an agent reply after Run. [Commands](../../packages/ui/app/lib/session/commands.ts) record the inline result identity but do not send a follow-up message. Confirm whether the server owns any follow-up or the user should send it manually.
- [ ] **Company sign-in status** — [Tracker and knowledge authorization](../../packages/ui/app/composables/settings/useConnectionAuthorization.ts) can return no device flow ID. The row can keep showing its waiting message until refreshed. Decide what should indicate completion.
- [ ] **Code host sign-in timeout** — After five minutes [authorization](../../packages/ui/app/composables/settings/useConnectionAuthorization.ts) silently refreshes the account list. Decide whether a timed-out sign-in needs an explicit retry message.
- [ ] **Refused session deletion** — [History](../../packages/ui/app/lib/session/history.ts) restores the row on rejection, after detaching direct children and clearing the active selection. Decide which relationships and selection to restore after a partial failure.
- [ ] **Actions without a working folder** — A local [session menu](../../packages/ui/app/components/session/Menu.vue) can offer Copy path or Show in Finder with an empty working directory. Decide whether to hide these actions as the Chats group does.
- [ ] **Profile sign-out feedback** — If [profile sign-out](../../packages/ui/app/components/settings/account/Profile.vue) rejects, the profile lacks the account menu's failure notification. Decide where to report the failure and how to offer another attempt.
- [ ] **Changing workspace during pull request editing** — If the [dialog](../../packages/ui/app/composables/review/usePullRequest.ts) survives a session or connection change, the edited proposal can belong to the previous repository. Decide when to close, retain edits or explicitly request a fresh proposal.
