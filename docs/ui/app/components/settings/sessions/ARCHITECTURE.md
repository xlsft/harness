# Session preference fields

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/sessions)

![An unrelated field stays editable. Replacing the connection retires outstanding edits.](architecture.svg)

[usePreferenceFields](../../../../../../packages/ui/app/composables/settings/usePreferenceFields.ts) takes each section's initial scalar values. The [preferences store](../../../../../../packages/ui/app/stores/preferences.store.ts) lets concurrent readers share one request. Disconnecting immediately releases the pending request even if the next connection reuses the client. An earlier response cannot clear a newer request. [Context](../../../../../../packages/ui/app/components/settings/sessions/Compaction.vue), [language tools](../../../../../../packages/ui/app/components/settings/sessions/Tools.vue) and [pull requests](../../../../../../packages/ui/app/components/settings/sessions/PullRequests.vue) read only their selected fields. Each edit sends a single key. A managed tool setting takes precedence over the personal choice.

A pending change disables its own field. A refusal restores that field's prior value and maps its error to the corresponding group. Confirmation reads only the submitted key from the response so other pending fields keep their values. The [connection version](../../../../../../packages/ui/app/stores/connection.store.ts) invalidates reads and writes after reconnect. Run `pnpm exec vitest run test/settings/preferenceFields.test.ts test/settingsTools.test.ts test/settingsCompaction.test.ts`.

[Agent limits](../../../../../../packages/ui/app/components/settings/sessions/Agents.vue) share the initial read. The editor sends all five limits together and locks the group until the server responds. A refusal restores the last accepted batch. The [batch test](../../../../../../packages/ui/test/settings/agentLimits.test.ts) covers the numeric fields and fractional budgets.
