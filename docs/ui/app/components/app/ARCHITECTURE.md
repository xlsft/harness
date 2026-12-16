# Application sidebar

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/app)

![Sidebar actions and session navigation. A title edit cannot follow a session ID onto another server.](architecture.svg)

[Sidebar](../../../../../packages/legacy/web/app/components/app/Sidebar.vue) composes session navigation and project badges. [useSidebarSections](../../../../../packages/legacy/web/app/composables/session/useSidebarSections.ts) owns grouping, pin order and disclosure. [Session tree helpers](../../../../../packages/legacy/web/app/lib/session/tree.ts) determine grouping and parent relationships. Apply limits to top-level rows so expanded children stay with their parent.

| Value | Owner |
| --- | --- |
| Pinned session | Session metadata from the store |
| Pinned group | [Browser-local group keys](../../../../../packages/legacy/web/app/composables/settings/usePinnedKeys.ts) |
| History grouping | [View choice](../../../../../packages/legacy/web/app/composables/settings/useViewChoice.ts) |
| Folder badge and menu selection | [Issue workspace bindings](../issues/ARCHITECTURE.md) |

When extending a group action, keep the menu's selected folder and the badge's resolved project consistent. A remote session path belongs to another machine.

## From store order to visible rows

1. The [session store](../../../../../packages/legacy/web/app/stores/session.store.ts) supplies non-archived sessions. The sidebar partitions this sequence once. Pinned sessions form an unlimited tree and stay out of the folder groups.
2. Group the remainder by directory, project or a flat list. A project action uses the first local checkout, even when a newer session belongs to a remote machine. A worktree resolves to its main checkout in project mode.
3. Put pinned groups before the remaining groups, preserving order within each partition. The menu reads the same pin state that controls placement.
4. A closed group skips tree construction. Folding a parent hides its descendants. Show more lifts the five-root limit for that group until the sidebar unmounts. Closing and reopening a group preserves both choices.

Run `pnpm exec vitest run test/sidebarSections.test.ts test/sessionTree.test.ts test/folderProjects.test.ts test/sidebarHeader.test.ts test/settings/pinnedKeys.test.ts` from the UI package.

## External destinations

[AppExternalLink](../../../../../packages/legacy/web/modules/platform/components/AppExternalLink.vue) is shared by settings, [SSH sign-in](../../../../../packages/legacy/web/app/components/ssh/ConnectModal.vue) and [extension facts](../../../../../packages/legacy/web/app/components/extensions/Facts.vue). On the web the browser handles the anchor, including modifier keys. On desktop the [platform opener](../../../../../packages/legacy/web/modules/platform/desktop.ts) handles the click in the system browser. [Session links](../../../../../packages/legacy/web/app/composables/session/useSessionLinks.ts) have a separate choice of embedded or external browsing. Check both paths in [the link tests](../../../../../packages/legacy/web/test/appExternalLink.test.ts).

Use the default anchor for browser navigation. Use `as="button"` for commands that already open a destination through the host. The button retains the calling view's slot, classes and accessible name. It has no form submission behavior. Both hosts route the command to the platform opener. The [browser path](../../../../../packages/legacy/web/test/platformLinks.test.ts) accepts absolute HTTP and HTTPS URLs and isolates the new tab. Desktop also supports native settings destinations.

## Global search

[useSearchResults](../../../../../packages/legacy/web/app/composables/navigation/useSearchResults.ts) scopes each result group to the current connection. The [search scopes](../../../../../packages/legacy/web/app/lib/search.ts) define tab order, arrow navigation and valid prefixes. All has no prefix. Session changes invalidate file results. File searches run immediately. Transcript and artifact searches wait 200 ms. Closing the dialog cancels pending delays and retires responses. All shows up to six files, eight transcript matches and four artifacts. A dedicated scope allows fifty results. [Modal tests](../../../../../packages/legacy/web/test/searchModal.test.ts) cover changing servers and sessions.

## Navigation and rename

[useSidebarActions](../../../../../packages/legacy/web/app/composables/navigation/useSidebarActions.ts) coordinates header controls, search, settings, folder links and row actions. The sidebar and search share [useSessionNavigation](../../../../../packages/legacy/web/app/composables/session/useSessionNavigation.ts) for new drafts with an optional folder. A connection change clears menus and title drafts synchronously before blur can rename a matching ID on another server. The visible editor selects its own input. See [sidebar tests](../../../../../packages/legacy/web/test/sidebarActions.test.ts).

[useSearchPalette](../../../../../packages/legacy/web/app/composables/navigation/useSearchPalette.ts) combines local sessions, folders and commands with independent [search results](../../../../../packages/legacy/web/app/composables/navigation/useSearchResults.ts). Changing the query or scope retires prior rows before the debounce delay. A chosen row keeps its key when another source inserts results above it. Title and transcript matches for one session have separate keys and open the same session. Pointer activation and Enter share one navigation path. [Modal](../../../../../packages/legacy/web/app/components/search/Modal.vue) owns focus and scrolling and leaves composition keys and tab controls alone.

[useSidebarActions](../../../../../packages/legacy/web/app/composables/navigation/useSidebarActions.ts) gives a single session or group the menu and ignores stale close events. [RowMenu](../../../../../packages/legacy/web/app/components/session/RowMenu.vue) owns the visible trigger, folder actions and confirmation for both sidebar copies. useSessionCommands derives menu entries and keyboard shortcuts from the same capability checks. Repeated and composing key events cannot confirm deletion. Sidebar and page menus share [command dispatch](../../../../../packages/legacy/web/app/composables/navigation/useRowMenuAction.ts). They close before invoking an action and report failures using the originating menu’s title. GroupMenu supplies pinning and project bindings. Menu adds window and export targets.
