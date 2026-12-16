# Issue workspace

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/issues)

![Issue workspace and card selection. New connections retire both pending reads and the navigation that would start further reads.](architecture.svg)

[The store](../../../../../packages/legacy/web/app/stores/issues.store.ts) owns workspace reads and their results. [Card selection](../../../../../packages/legacy/web/app/lib/issues/selection.ts) owns the detail snapshot and its related reads. Opening a card can load data from both a server and the current device. Keep the same selection identity through those reads.

[Detail](../../../../../packages/legacy/web/app/components/issues/Detail.vue) delegates edits, stage moves, navigation and deletion to [useIssueDetail](../../../../../packages/legacy/web/app/composables/issues/useIssueDetail.ts). The controller checks the mounted card and connection after each mutation and refresh. Reloading a previous ID would select it again.

[useIssueDrafts](../../../../../packages/legacy/web/app/composables/issues/useIssueDrafts.ts) provides independent locks for board, stage, saved view, comment and relation inputs. Comments preserve original whitespace. Successful requests clear only unchanged inputs. See [detail tests](../../../../../packages/legacy/web/test/issues.detail.test.ts).

## Generated workspace operations

The [issue store](../../../../../packages/legacy/web/app/stores/issues.store.ts) binds project deletion to ProjectService and board, card, comment and saved view mutations to BoardService. Folder links and session preparation use LocalTrackerService on the active client. The [tracker store](../../../../../packages/legacy/web/app/stores/trackers.store.ts) uses the same generated service to inspect a local authorization flow. Callers pass generated request fields and receive the original responses.

The [adapter](../../../../../packages/legacy/web/app/lib/issues/connect.ts) still coordinates device and company connections. After a successful board sync it requests a device sync. A device failure leaves the successful board mutation intact and the next scheduled device sync retries.

## Project and filter changes

[useIssueWorkspace](../../../../../packages/legacy/web/app/composables/issues/useIssueWorkspace.ts) owns the selected project and board. It loads projects and saved views together, retains a valid selection, then requests boards and the selected board's cards. It checks the connection and navigation revision before starting each dependent read. Disposing the frame retires the sequence. This protects the new workspace even when it reuses IDs from the old connection.

[Frame](../../../../../packages/legacy/web/app/components/issues/Frame.vue) routes project choices and saved view navigation through one selection handler. [useIssueList](../../../../../packages/legacy/web/app/composables/issues/useIssueList.ts) owns board and list modes and converts saved views into editable fields. Both list reads and saved view creation use its normalized filter. Its list watcher clears obsolete results through the store, then loads the new project with all saved filters applied. The board response never starts a second list request. Switching to list mode or editing a filter waits 200 ms. The watcher cancels its timer on another change or when the frame closes.

Card mutations still refresh the board and active list together. Completing a board read leaves a list failure visible so Retry can load the same project again. The [frame tests](../../../../../packages/legacy/web/test/issues.frame.test.ts) check fast and slow board responses, saved views, rapid search edits and retry.

## Multiline edits

[UiTextarea](../../../../../packages/legacy/web/modules/ui/components/form/textarea/Textarea.vue) uses the plain variant and native row counts for issue descriptions, comments and project notes. Detail passes the current description as a value and saves only on the native change event. Typing a comment or editing a project updates a local draft until the form submits. The control forwards read-only access and leaves the save decision to the caller.

## Tracker connections

The [tracker store](../../../../../packages/legacy/web/app/stores/trackers.store.ts) shares a pending connection list with issue editors through the [issues store](../../../../../packages/legacy/web/app/stores/issues.store.ts). A completed or failed read releases the request. Changing servers immediately retires it. [Connection settings](../../../../../packages/legacy/web/app/composables/settings/useConnectionCatalog.ts) can join this read on mount. A save, removal, connection test or completed sign-in forces a fresh request. An earlier result cannot replace the settings list. See the [tracker tests](../../../../../packages/legacy/web/test/trackers.store.test.ts).

[Tracker choices](../../../../../packages/legacy/web/app/composables/issues/useTrackerChoices.ts) derive each editor's options without mutating the shared catalog. A project offers Internal and enabled tracker IDs. A personal board also retains disabled connections referenced by existing stages. A shared board offers only company connections. Board selectors use scope and ID together. The [choice tests](../../../../../packages/legacy/web/test/issues.trackers.test.ts) cover each scope.

## Folder bindings

Only new projects need the tracker list and administrator check for the Global option. Editing an existing project reads folder links directly, even when the tracker service is unavailable. The project's own access level controls editing and sharing. The [project tests](../../../../../packages/legacy/web/test/issues.project.test.ts) check both paths with an unavailable tracker service.

[ProjectForm](../../../../../packages/legacy/web/app/components/issues/ProjectForm.vue) edits the project's direct binding. [useFolderProjects](../../../../../packages/legacy/web/app/composables/issues/useFolderProjects.ts) loads the sidebar's own list and links together. It clears both on a connection change and ignores superseded reads. [resolveFolderLink](../../../../../packages/legacy/web/app/lib/issues/folder.ts) matches a whole path or the longest matching parent. Both the menu and badge use that choice.

Run `pnpm exec vitest run test/issues.store.test.ts test/issues.detail.test.ts test/folderProjects.test.ts` from the UI package. Include switching cards mid-save and switching servers mid-read.

## Edit a board or project

[BoardForm](../../../../../packages/legacy/web/app/components/issues/BoardForm.vue) and [ProjectForm](../../../../../packages/legacy/web/app/components/issues/ProjectForm.vue) own their drafts, permissions and store calls. [Editor](../../../../../packages/legacy/web/app/components/issues/Editor.vue) owns the form, error notice and action row. Pass a remove operation only when deletion is available. The second activation confirms deletion. [useFormSubmission](../../../../../packages/legacy/web/app/composables/forms/useFormSubmission.ts) gives both mutations one pending flag, so a submit event cannot start a save during removal. Test both directions in `test/issues.editor.test.ts`.

Board and filtered list requests have independent counters in the issues store. Clearing a view or switching connections retires its pending reads. Only the latest request for each view can replace cards or report a failure. This keeps an old search error from showing Retry over fresh results.

The issues store resolves operations through useSessionClient and tracks the shared connection version. Switching transport clears the workspace and selected card synchronously, even if the replacement reuses the same issues service. Per-view counters retire late results independently.

## Independent workspace reads

The store tracks a separate revision for projects, board choices, the open board, filtered cards and saved views. Each read can publish data or report failure only while its revision is current. A new project read invalidates the old project's default creation check. A connection change retires all five revisions and clears the card selection. An empty board or list selection clears its rows synchronously.

[Workspace tests](../../../../../packages/legacy/web/test/issues.store.test.ts) cover late failures after disconnect, a superseded empty project list, default creation already in progress and failures from current reads.

## Inline creation

[useIssueCreation](../../../../../packages/legacy/web/app/composables/issues/useIssueCreation.ts) binds the board name, saved view name and each card title to independent [submission locks](../../../../../packages/legacy/web/app/composables/forms/useFormSubmission.ts). Card drafts belong to the board and stage together. The frame pairs a stage with its rows and draft before rendering. Other columns remain usable while one write is pending.

The command trims the submitted snapshot. On success it clears only an unchanged input, then refreshes the relevant collection. A failed write leaves the draft available for retry. A connection change discards the old stage map and a late success cannot refresh a replacement workspace. [Frame tests](../../../../../packages/legacy/web/test/issues.frame.test.ts) exercise double submits, parallel stages, edits during creation and retry.

## External commands

Board keys, tracker actions and pull request buttons use the shared opener. Keys without a tracker URL remain text. See [external destinations](../app/ARCHITECTURE.md#external-destinations) for the host behavior.

An immediate refresh after a card edit consumes the pending filter change and cancels its timer. The next search edit schedules a fresh delay. Closing the workspace also cancels the timer.

Saved view removal locks only the selected ID. Failure releases it for retry. Switching connections or unmounting the frame retires the pending removals so their completions cannot refresh a different workspace or display an obsolete error.

[useIssueWorkspace](../../../../../packages/legacy/web/app/composables/issues/useIssueWorkspace.ts) coordinates project and board selection, list filters and creation drafts. Project changes immediately invalidate the previous board and cards in the issues store. Sync, output retry and card moves share a scoped refresh of the board and filtered list. Each command stays locked until refresh completes. Rejected moves also refresh to reconcile version conflicts. Leaving a board retires pending feedback and follow-up reads, even when the new server reuses its ID. Drag state stays in Frame and clears on drag end.

[useTrackerChoices](../../../../../packages/legacy/web/app/composables/issues/useTrackerChoices.ts) resolves references from the filtered catalog. Project selection uses scoped keys if IDs collide. Board inputs and outputs share [TrackerBinding](../../../../../packages/legacy/web/app/components/issues/TrackerBinding.vue). Each row owns its preview, pending state and field suggestions. Moving a stage preserves its result. Changing the connection, query or project retires the previous preview. All field inputs on an output share one datalist.
