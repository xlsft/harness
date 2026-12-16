# Diff panel

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/diff)

![Diff comment placement and delivery. When two matches have equal distance, the original hunk breaks the tie.](architecture.svg)

[Pane](../../../../../packages/legacy/web/app/components/diff/Pane.vue) renders virtualized rows and owns focus, the view menu and scrolling. The session is the source of review identity. A file jump expands the file before resolving the row index on the next render.

- [useSessionDiff](../../../../../packages/legacy/web/app/composables/review/useSessionDiff.ts) provides comparisons, grouped files, totals, visible rows and viewed state. The panel displays one summary row using file statistics, so collapsed files count even when their hunks have not loaded.
- [useDiffFiles](../../../../../packages/legacy/web/app/composables/review/useDiffFiles.ts) loads expanded files for the current connection, session, base and version. Each rendered row computes the visible prefix and remaining line count together. The header keeps every loaded hunk for copying. Changing sessions, connections or comparison bases resets line limits.
- [useDiffReview](../../../../../packages/legacy/web/app/composables/review/useDiffReview.ts) owns comment threads and replies.
- [useViewChoice](../../../../../packages/legacy/web/app/composables/settings/useViewChoice.ts) remembers unified or split layout across sessions. Review state stays scoped to the session.

Run `pnpm exec vitest run test/diffPane.test.ts test/useSessionDiff.test.ts test/settings/viewChoice.test.ts` from the UI package. Switch layout while a file is collapsed and follow a file jump after switching sessions.

## Patch ownership

[View](../../../../../packages/legacy/web/app/components/diff/View.vue) renders one patch in unified or split mode. A [transcript edit](../../../../../packages/legacy/web/app/components/transcript/tool/Call.vue) supplies the path, tool verb and hunks. The inline view owns its layout toggle and caps the output height. The review pane supplies the saved layout and the comment model instead. It draws one header per file and delegates line editing to [Draft](../../../../../packages/legacy/web/app/components/diff/Draft.vue) through View. [Attempt comparison](../../../../../packages/legacy/web/app/components/transcript/Attempts.vue) composes the complete pane for each available session. The diff components have no dependency on transcript components.

[Patch rows](../../../../../packages/legacy/web/app/lib/files/patch.ts) number old and new lines once. Split mode pairs consecutive removals and additions within a hunk and resets pairing at context lines. Unified mode shares these coordinates. Deleted lines anchor to the old side. Added and context lines anchor to the new side.

[useDiffComments](../../../../../packages/legacy/web/app/composables/review/useDiffComments.ts) indexes rows by text and chooses the nearest match on the same side. The original hunk breaks ties when edits repeat line numbers. A detached draft stays above the patch and retains its hunk. The controller manages line edits and per-thread replies. View owns focus and keyboard events. useDiffReview owns session delivery.

Run `test/diffView.test.ts`, `test/diffDraft.test.ts`, `test/transcriptOutput.test.ts` and `test/attemptsInline.test.ts` to exercise keyboard shortcuts, tool output and comparisons.

## File commands

[FileHeader](../../../../../packages/legacy/web/app/components/diff/FileHeader.vue) owns disclosure, menu visibility and viewed state. It passes an absolute path to Files and the native host, and a working-directory-relative mention to the composer. [File commands](../../../../../packages/legacy/web/app/composables/files/useFileCommands.ts) share the attachment queue and native capabilities with [file menus](../../../../../packages/legacy/web/app/composables/files/useFileActions.ts). The Files pane consumes the requested path through [file navigation](../../../../../packages/legacy/web/app/composables/files/useFileNavigation.ts).

Exercise browser and desktop availability, renamed files, clipboard content and attachment paths in `test/diffFileHeader.test.ts` and `test/fileActions.test.ts`.

## Pull request creation

[Details](../../../../../packages/legacy/web/app/components/details/Pane.vue) supplies the session ID and opens [PullRequest](../../../../../packages/legacy/web/app/components/diff/PullRequest.vue). [usePullRequest](../../../../../packages/legacy/web/app/composables/review/usePullRequest.ts) requests a branch proposal from the [VCS store](../../../../../packages/legacy/web/app/stores/vcs.store.ts) and copies title, body and base branch into the editable form. A missing provider or blank title blocks submission. Draft and monitoring choices stay local to the dialog.

Creation sends a snapshot of those five fields. The client owns pushing and provider selection. Success closes the dialog and offers a notification action that delegates to the platform. Rejection preserves the edits for retry. Run `test/pullRequestForm.test.ts`, `test/pullRequest.test.ts` and `test/vcs.test.ts`.

Each opening has its own revision. Closing invalidates pending branch reads and errors. An earlier create keeps the submission lock until it settles. Success still offers the resulting link but cannot close a newer dialog.

[Attempt comparison](../../../../../packages/legacy/web/app/components/transcript/Attempts.vue) polls every three seconds, skipping a tick while a request is active. Keep or Discard supersedes an earlier read. A group switch or unmount retires pending results, errors and notifications. The [comparison tests](../../../../../packages/legacy/web/test/attemptsInline.test.ts) cover late replies, cleanup and resuming the next scheduled poll.

[Diff modes](../../../../../packages/legacy/web/app/lib/files/diff.mode.ts) define the ordered layouts and localized labels. DiffPane persists the selection via useViewChoice while DiffView keeps inline UiTabs local. [DiffThread](../../../../../packages/legacy/web/app/components/diff/Thread.vue) presents replies and emits edit, remove and reply intents. useDiffComments retains line drafts and reply text across layout changes. DiffDraft owns input focus on mount. useDiffReview retains session delivery policy.
