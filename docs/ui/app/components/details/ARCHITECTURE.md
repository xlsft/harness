# Session details and destinations

![Session details and destinations. A remote machine offers copy actions. Local sessions can also open a terminal.](architecture.svg)

[UI architecture](../../../ARCHITECTURE.md) · [Panel host](../pane/ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/details)

[Session menus](../../../../../packages/legacy/web/app/composables/session/useSessionMenus.ts) own folder and branch actions. A local machine can open a terminal. Remote machines offer copy actions. Relay navigation requires both an active relay and a URL.

The Details panel supplies the pull request URL and keeps the status, number and tooltip in its own slot. See [external destinations](../app/ARCHITECTURE.md#external-destinations) for the host behavior.

[DetailsSection](../../../../../packages/legacy/web/app/components/details/Section.vue) shares headings and action slots across environment, context, outputs, changes and activity. Environment alone owns the drag handle. [useSessionDetails](../../../../../packages/legacy/web/app/composables/session/useSessionDetails.ts) binds relay and PR monitoring to independent locks, retiring feedback on session or connection changes. [Session summaries](../../../../../packages/legacy/web/app/lib/session/details.ts) use the shared edit-tool classification for output names, including MultiEdit, and sessionActivity for supported task and agent summaries.
