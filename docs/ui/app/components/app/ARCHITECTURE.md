# Application sidebar

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/app)

![Sidebar.vue coordinates Session tree, usePinnedKeys, useFolderProjects. A local project badge and its menu checkmark must resolve to the same folder binding.](architecture.svg)

[Sidebar](../../../../../packages/ui/app/components/app/Sidebar.vue) composes session navigation and project badges. It owns which groups are open and how much of each group is visible. [Session tree helpers](../../../../../packages/ui/app/lib/session/tree.ts) determine grouping and parent relationships. Apply limits to top-level rows so expanded children stay with their parent.

| Value | Owner |
| --- | --- |
| Pinned session | Session metadata from the store |
| Pinned group | [Browser-local group keys](../../../../../packages/ui/app/composables/settings/usePinnedKeys.ts) |
| History grouping | [View choice](../../../../../packages/ui/app/composables/settings/useViewChoice.ts) |
| Folder badge and menu selection | [Issue workspace bindings](../issues/ARCHITECTURE.md) |

When extending a group action, keep the menu's selected folder and the badge's resolved project consistent. A remote session path belongs to another machine.

Run `pnpm exec vitest run test/sessionTree.test.ts test/folderProjects.test.ts test/sidebarHeader.test.ts test/settings/pinnedKeys.test.ts` from the UI package.
