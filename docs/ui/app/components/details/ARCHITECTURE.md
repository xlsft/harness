# Session details and destinations

![Session details and destinations. A remote machine offers copy actions. Local sessions can also open a terminal.](architecture.svg)

[UI architecture](../../../ARCHITECTURE.md) · [Panel host](../pane/ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/details)

[Session menus](../../../../../packages/ui/app/composables/session/useSessionMenus.ts) own folder and branch actions. A local machine can open a terminal. Remote machines offer copy actions. Relay navigation requires both an active relay and a URL.

The Details panel supplies the pull request URL and keeps the status, number and tooltip in its own slot. See [external destinations](../app/ARCHITECTURE.md#external-destinations) for the host behavior.
