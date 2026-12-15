# Activity across panels

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/pane)

![Activity selectors provide common status and ordering for panels and plan items.](architecture.svg)

[Session activity](../../../../../packages/ui/app/lib/session/activity.ts) reads event order and ignores missing IDs. [Agents](../../../../../packages/ui/app/components/agents/Pane.vue) and [Tasks](../../../../../packages/ui/app/components/tasks/Pane.vue) supply their domain rows to [UiActivityPanel](../../../../../packages/ui/modules/ui/components/data/activity-panel/ActivityPanel.vue). Each panel owns clearing finished rows. [Details](../../../../../packages/ui/app/components/details/Pane.vue) builds one summary per supported capability. [Plan items](../../../../../packages/ui/app/lib/session/todoWork.ts) count only linked IDs on in-progress items. A queued agent counts as active. Task output supplies the first localhost port, when present.

Change the predicate once when introducing a state. Verify summaries, rows and plan counts with `pnpm exec vitest run test/tasksActivity.test.ts test/todoWork.test.ts`.

## Escape priority

[PaneHost](../../../../../packages/ui/app/components/pane/Host.vue) and [session shortcuts](../../../../../packages/ui/app/composables/accessibility/useShortcuts.ts) defer to the same [overlay check](../../../../../packages/ui/app/lib/a11y/keyboard.ts). Escape reaches focused controls first. A full-screen host consumes the bubbling event at the document before the window can interrupt a running turn. Holding Escape cannot dismiss another layer or interrupt the turn through key repeat. A fresh press after leaving full screen can interrupt it. The [integration test](../../../../../packages/ui/test/paneHost.test.ts) mounts both listeners.

## Panel data and actions

| Surface | Owner and lifetime | Coverage |
| --- | --- | --- |
| Tasks and agents | [Activity icons](../../../../../packages/ui/app/lib/panes/activity.ts) keep running tasks and workflows animated and agents static. [Tasks](../../../../../packages/ui/app/components/tasks/Pane.vue) groups agents by phase in one pass and computes counts per graph change. Timer ticks reuse both results. Undeclared phases come first, then declared phases in order, including empty ones. | [Activity tests](../../../../../packages/ui/test/tasksActivity.test.ts) |
| Simulator | The last action stays visible for four seconds. [Shared time](../../../../../packages/ui/app/composables/platform/useNow.ts) releases the clock when its last reader leaves. | [Simulator tests](../../../../../packages/ui/test/simulatorPane.test.ts) |
| Side chat | The [controller](../../../../../packages/ui/app/lib/sidechat/controller.ts) creates a tab when the user chooses a model or effort without an active tab. Later choices update the current tab. | [Side chat tests](../../../../../packages/ui/test/sidechat.test.ts) |
| Files | The [workspace](../../../../../packages/ui/app/composables/files/useFileWorkspace.ts) shares a directory read across reveal, expansion and refresh. Session, folder, connection or ignored-file visibility changes retire old reads. Preview, pinning, selection and close fallback reuse a pending tab read. Later selections revalidate the ETag. A refresh after a write can supersede an older read. | [Workspace tests](../../../../../packages/ui/test/fileWorkspace.test.ts) |
| Details | [Session menus](../../../../../packages/ui/app/composables/session/useSessionMenus.ts) own folder and branch actions. A local machine can open a terminal. Remote machines offer copy actions. Relay navigation requires both an active relay and a URL. | [Details](../../../../../packages/ui/app/components/details/Pane.vue) |
| Artifacts | The page and pane share the [list lifecycle](../artifacts/ARCHITECTURE.md) and own independent selections. | [Artifact tests](../../../../../packages/ui/test/artifactsPage.test.ts) |
