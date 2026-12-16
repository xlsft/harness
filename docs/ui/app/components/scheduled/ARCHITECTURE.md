# Scheduled tasks

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/ui/app/components/scheduled)

![Scheduled task commands and history. Switching servers retires command feedback and creates independent locks.](architecture.svg)

The [page](../../../../../packages/ui/app/components/scheduled/Page.vue) owns the selected tab and editor draft. The list controller loads choices and schedules together. Its five-second poll skips writes and explicit history loads. Leaving the page stops polling and releases the open history.

The [schedule store](../../../../../packages/ui/app/stores/schedule.store.ts) joins list requests and replaces them after a write. The list, history and machine choices have separate request counters. A history response belongs to the schedule selected when the request began. Personal hosts and folders settle independently so an unavailable history service leaves machine selection usable.

Opening the page when scheduling is disabled currently enables it once per connection. This [pending product decision](../../../inactive-actions.md) is unchanged. The write goes through the [preferences store](../../../../../packages/ui/app/stores/preferences.store.ts) so a later settings read cannot join a pre-activation request. [Schedule tests](../../../../../packages/ui/test/schedule.store.test.ts) cover shared reads, activation, reconnect and selection changes.

The shared connection version identifies the owner of each list and history read. Each operation resolves the generated [AgentService](../../../../../packages/ui/app/gen/harness/agent/v1/agent_pb.ts) on the current connection. The store converts a draft into a schedule, picks the target device for moves and maps `queuedOnOtherDevice` to the list's `queued` flag. The [test fixture](../../../../../packages/ui/test/fixtures/work/schedule.ts) registers individual scheduling methods on the shared agent router. Its errors carry Connect status codes so the same validation messages reach the form.

[useScheduleList](../../../../../packages/ui/app/composables/schedule/useScheduleList.ts) binds commands, a separate history lock and inline feedback to each connection. Accepted writes force a fresh list including open history. Reconnecting releases the previous locks. A late completion cannot refresh another server. [Page tests](../../../../../packages/ui/test/scheduledPage.test.ts) exercise the polling and command lifetimes.

Page creates initial values for new tasks, templates and edits. [useScheduleForm](../../../../../packages/ui/app/composables/schedule/useScheduleForm.ts) owns a detached draft, reads hosts and folders from the schedule store and retains the original folder. Simple timing edits update cron synchronously. useFormSubmission snapshots the draft and locks the request. Only a save on its original connection notifies the list. Modal uses UiField, UiSettingsSelect, UiSettingsToggle and UiDisclosureRow.
