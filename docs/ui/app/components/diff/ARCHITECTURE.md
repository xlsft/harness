# Diff panel

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/diff)

![Pane.vue coordinates useSessionDiff, useDiffReview, useViewChoice. Expand a collapsed file before resolving its scroll position in the visible rows.](architecture.svg)

[Pane](../../../../../packages/ui/app/components/diff/Pane.vue) renders virtualized rows and owns focus, the view menu and scrolling. The session is the source of review identity. A file jump expands the file before resolving the row index on the next render.

- [useSessionDiff](../../../../../packages/ui/app/composables/review/useSessionDiff.ts) provides comparisons, grouped files, visible rows and viewed state.
- [useDiffReview](../../../../../packages/ui/app/composables/review/useDiffReview.ts) owns comment threads and replies.
- [useViewChoice](../../../../../packages/ui/app/composables/settings/useViewChoice.ts) remembers unified or split layout across sessions. Review state stays scoped to the session.

Run `pnpm exec vitest run test/diffPane.test.ts test/useSessionDiff.test.ts test/settings/viewChoice.test.ts` from the UI package. Switch layout while a file is collapsed and follow a file jump after switching sessions.
