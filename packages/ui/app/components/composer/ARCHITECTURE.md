# Message composer

![Frame.vue coordinates Box.vue, useComposerDraft, useComposerAttachments. A queued edit must stay with the session where it was typed.](architecture.svg)

[Frame](Frame.vue) coordinates the active session and the send action. [Box](Box.vue) owns editor interactions such as mention navigation, paste and drag events. Keep the draft editable while the UI prepares a send.

## Draft lifetime

[useComposerDraft](../../composables/composer/useComposerDraft.ts) saves text and mode under the session ID. The ID watcher runs synchronously so a queued text edit cannot cross into the next session. Empty normal drafts can be removed. An empty shell draft still carries a mode. Presets must leave real drafts untouched.

## Files and models

[useComposerAttachments](../../composables/composer/useComposerAttachments.ts) owns file selection, rejected items and preview cleanup. Route new attachment entry points through this owner so preview resources follow the file list. [Models](Models.vue) delegates favorites to [usePinnedKeys](../../composables/settings/usePinnedKeys.ts). Use the row key to distinguish models offered by separate engines.

Run `pnpm exec vitest run test/composerDraft.test.ts test/composerAttachments.test.ts test/settings/pinnedKeys.test.ts` from the UI package. Exercise a session switch immediately after typing and remove a file with its preview open.
