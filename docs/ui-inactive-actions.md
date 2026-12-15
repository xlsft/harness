# Inactive UI actions

Reviewed on 15 December 2026. This is a follow-up list for the Nuxt UI. The review traced controls in `packages/ui/app/components` and `packages/ui/app/pages` through their callers, events and handlers. The steps below are reproduction instructions based on source inspection. They have not been run in a browser.

Each entry covers an enabled control reachable through the application. Disabled previews, already selected choices and unused component variants are excluded. Check off each entry after verifying the affected path.

## Missing handlers

- [ ] **Send output to chat** — In a session with background tasks enabled, open **More tools → Background tasks**. Expand a running task with output and click **Send output to chat**. The [task button](../packages/ui/app/components/tasks/Pane.vue#L190) has no click handler. The draft and transcript stay unchanged. The choice between inserting a draft and sending immediately is still open.
- [ ] **Fork to continue** — Open a local session that has [ended](../packages/ui/app/lib/session/reducer.ts#L1170). Click **Fork to continue** in the banner replacing the composer. The [button](../packages/ui/app/components/composer/Frame.vue#L322) has no click handler. No fork is created.
- [ ] **Outputs file names** — Open a session where a Write, Edit, NotebookEdit or DocumentEdit tool recorded a [file path](../packages/ui/app/components/details/Pane.vue#L46). Open **Session details → Outputs** and select a filename. The [link](../packages/ui/app/components/details/Pane.vue#L275) points to `#` with no file action. It can change the page fragment without opening the file.
- [ ] **User attachment chips** — Send a PDF or text file. Click its chip on the user message in the transcript. [User messages](../packages/ui/app/components/transcript/message/User.vue#L110) render these attachments as [file links](../packages/ui/app/components/transcript/message/Media.vue#L39) pointing to `#`. The chip never uses the attachment URL or object to open or download it. Image thumbnails have a separate viewer.

## Error notice actions

Open a transcript with an [error-level notice](../packages/ui/app/lib/session/reducer.ts#L918). The mock session [Referral bonus regression](../packages/ui/modules/rpc/runtime/scenario.ts#L59) includes a [provider overload notice](../packages/ui/modules/rpc/runtime/scenario.ts#L313). Use the buttons inside that notice. Its [parent](../packages/ui/app/components/transcript/Frame.vue#L351) passes only the notice. The separate turn footer has its own retry listener.

- [ ] **Retry now** — Click the [notice button](../packages/ui/app/components/transcript/session/Event.vue#L99). It emits `retry` without a listener. No retry starts.
- [ ] **Switch model** — Click the [adjacent button](../packages/ui/app/components/transcript/session/Event.vue#L105). It emits `switchModel` without a listener. No model picker opens and the model stays unchanged.

## Actions that silently stop for specific inputs

- [ ] **Retry after an attachment-only prompt** — In an existing session, send just a PDF or image with an empty text field. After the turn finishes, click **Retry** in the turn footer. The [composer](../packages/ui/app/components/composer/Frame.vue#L195) accepts the original message. The [transcript](../packages/ui/app/lib/session/reducer.ts#L382) keeps attachments separate from typed text. [Retry](../packages/ui/app/components/transcript/Frame.vue#L84) forwards only the empty text, so [send](../packages/ui/app/stores/session.store.ts#L720) returns before dispatch.
- [ ] **Read aloud with no spoken text** — Find a completed, non-interrupted turn whose answer contains only a Markdown image. With playback idle, click [Read aloud](../packages/ui/app/components/transcript/session/Event.vue#L198). [Speech cleanup](../packages/ui/app/lib/speech/speakable.ts#L7) strips the image and [playback](../packages/ui/app/composables/useReadAloud.ts#L60) exits without audio or feedback.
- [ ] **Read aloud without browser speech support** — Use a browser without `window.speechSynthesis` and an account with [no text-to-speech provider configured](../packages/ui/app/composables/useReadAloud.ts#L70). On a completed turn with ordinary text, click **Read aloud**. The [browser fallback](../packages/ui/app/composables/useReadAloud.ts#L48) returns silently while the control remains enabled.

## Misleading success

- [ ] **Copy on an attachment-only user message** — Use a disposable clipboard value for this check. Send a PDF or image without typed text, hover over the user message and click **Copy**. With clipboard writes allowed, the [message action](../packages/ui/app/components/transcript/Frame.vue#L245) passes the empty text to the [copy handler](../packages/ui/app/components/transcript/Frame.vue#L56). It writes an empty string over the clipboard and reports **Message copied**. No attachment is copied.

- [ ] **Unconfirmed diff comment or reply** — In a test session, interrupt the connection immediately after submitting a diff comment or reply. The [review model](../packages/ui/app/composables/useDiffReview.ts) marks comments as sent and appends replies before the send completes. If the request rejects, the local thread can appear sent without a matching message in the transcript. Check the transcript again after reconnecting. A failed request can still have reached the server, so resending may duplicate the message. Recovery behavior is pending product review.

## Placeholder data

- [ ] **Generated process ID for a running task** — Open **More tools → Background tasks** and inspect the metadata of a running task. The [task panel](../packages/ui/app/components/tasks/Pane.vue) displays a [synthetic number](../packages/ui/app/lib/fixtures/tasks.ts) because the task contract has no process ID. It does not identify a real process and must not be used to manage one. The display is unchanged pending product review.

## Destructive actions without confirmation

- [ ] **One-click deletion of an additional API key** — In provider settings, open an editable provider with a disposable additional key. Click **Delete** beside that key. The [credentials editor](../packages/ui/app/components/settings/models/Credentials.vue#L61) immediately requests deletion without asking the user to confirm the selected key. Keep the current behavior pending product review.
