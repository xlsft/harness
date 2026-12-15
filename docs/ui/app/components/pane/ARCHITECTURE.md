# Activity across panels

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/pane)

![Activity selectors provide common status and ordering for panels and plan items.](architecture.svg)

[Session activity](../../../../../packages/ui/app/lib/session/activity.ts) reads event order and ignores missing IDs. [Agents](../../../../../packages/ui/app/components/agents/Pane.vue) and [Tasks](../../../../../packages/ui/app/components/tasks/Pane.vue) supply their domain rows to [UiActivityPanel](../../../../../packages/ui/modules/ui/components/data/activity-panel/ActivityPanel.vue). Each panel owns clearing finished rows. [Details](../../../../../packages/ui/app/components/details/Pane.vue) builds one summary per supported capability. [Plan items](../../../../../packages/ui/app/lib/session/todoWork.ts) count only linked IDs on in-progress items. A queued agent counts as active. Task output supplies the first localhost port, when present.

Change the predicate once when introducing a state. Verify summaries, rows and plan counts with `pnpm exec vitest run test/tasksActivity.test.ts test/todoWork.test.ts`.
