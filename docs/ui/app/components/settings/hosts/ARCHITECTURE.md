# Machines and runner configuration

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/settings/hosts)

![Host groups, runner options, numeric drafts, wire conversion and token display.](architecture.svg)

[Frame](../../../../../../packages/legacy/web/app/components/settings/hosts/Frame.vue) renders the directory supplied by [useHostDirectory](../../../../../../packages/legacy/web/app/composables/hosts/useHostDirectory.ts). The directory separates always-on hosts from cloud runners and converts permitted groups into selection options. A team host needs a group. [Runners](../../../../../../packages/legacy/web/app/components/settings/hosts/Runners.vue) adds Everyone to the same options for both new and existing runners. A saved machine updates its capacity on change. A new machine keeps the draft local until Add machine.

[Machine](../../../../../../packages/legacy/web/app/components/settings/hosts/Machine.vue) presents a saved host and reports edits to Frame. [Capacity](../../../../../../packages/legacy/web/app/components/settings/hosts/Capacity.vue) applies the same input behavior to machines and runners. Only a per-user limit accepts zero. [Work](../../../../../../packages/legacy/web/app/components/settings/hosts/Work.vue) shows up to 20 jobs and offers cancellation for queued, preparing and running jobs.

[AddRow](../../../../../../packages/legacy/web/app/components/settings/AddRow.vue) shows the Add action until its owner opens the form. The [SSH editor](../../../../../../packages/legacy/web/app/components/settings/hosts/Ssh.vue) and always-on machine editor supply their own fields. Cancelling hides the fields and retains each draft. A successful SSH save resets and closes its draft. The always-on editor stays open to register another host.

[Registration](../../../../../../packages/legacy/web/app/components/settings/hosts/Registration.vue) binds the name and capacity to each creator’s draft. It disables Add machine for blank names and accepts additional validation from the creator. The audience slot holds team selection or runner visibility. Only runners supply a configuration slot. Close hides the editor without discarding inputs. After success, both creators clear the name. The always-on editor stays open and the runner editor closes. Check [the shared controls](../../../../../../packages/legacy/web/test/settings/hostRegistration.test.ts) before changing draft bindings.

[Config](../../../../../../packages/legacy/web/app/components/settings/hosts/Config.vue) describes each numeric limit once. A field key selects the draft property, its label gives the unit and the control receives its minimum, optional step and placeholder. [UiInput](../../../../../../packages/legacy/web/modules/ui/components/form/input/Input.vue) preserves the empty string. [runnerConfigFromForm](../../../../../../packages/legacy/web/app/lib/hosts/types.ts) converts submitted CPU, memory and timeout units. Placeholders stay out of the submitted values. The server owns the actual defaults and validation.

[Secret](../../../../../../packages/legacy/web/app/components/settings/Secret.vue) displays the token returned after creation. Each creator keeps its own instructions and clears its own value on Done. Keep the token out of the persisted configuration.

Run `pnpm exec vitest run test/settings/runnerConfig.test.ts test/cloudSessions.test.ts test/hosts.test.ts test/settings/clipboard.test.ts`. Check group visibility, the audience for a new runner, empty limits and the shared-cache warning.

## Apply machine changes

Each mounted section calls [useHostSettings](../../../../../../packages/legacy/web/app/composables/hosts/useHostSettings.ts) with its own refresh callback. A successful change reloads the host directory or emits a runner change. A failure leaves the form open and avoids a redundant directory read. The sections keep separate notices, tokens and removal confirmations. useHostSettings builds registration requests and clears only the submitted name. Runner settings include a detached configuration with converted limits. Run `pnpm exec vitest run test/settings/hostSettings.test.ts`.

A registration holds the section's [submission lock](../../../../../../packages/legacy/web/app/composables/forms/useFormSubmission.ts) until refresh completes. Changing servers clears the token, team selection and confirmation. Each server gets its own lock and error notice. A late registration cannot reveal a token, clear another draft or trigger another list request.

## Remote identities and bots

[Remote](../../../../../../packages/legacy/web/app/components/settings/hosts/Remote.vue) keys [RemoteControls](../../../../../../packages/legacy/web/app/components/settings/hosts/RemoteControls.vue) by connection version. Switching servers discards credentials, pending controls and destination drafts. [useRemoteSettings](../../../../../../packages/legacy/web/app/composables/hosts/useRemoteSettings.ts) checks the server and mounted scope before each subsequent read. It owns device policy and saves one destination snapshot at a time. [Destination](../../../../../../packages/legacy/web/app/components/settings/hosts/Destination.vue) owns machine choices and recent folders. The saved folder stays selectable even if the latest list omits it.

[useRemoteChat](../../../../../../packages/legacy/web/app/composables/hosts/useRemoteChat.ts) manages linked accounts and the personal Telegram bot. Only the latest request for a provider can replace its link. [Link](../../../../../../packages/legacy/web/app/components/settings/hosts/Link.vue) presents personal links, organization links and text codes. [useChatBotForm](../../../../../../packages/legacy/web/app/composables/settings/useChatBotForm.ts) serializes save and removal through the identity refresh. Failure preserves the token for retry. A successful change preserves destination edits.

Run `pnpm exec vitest run test/settings/remoteSettings.test.ts test/settings/remoteFolders.test.ts` to check switching servers, overlapping requests and draft retention.

## Concurrent directory reads

[Schedules](../../../../../../packages/legacy/web/app/stores/schedule.store.ts) ask the [hosts store](../../../../../../packages/legacy/web/app/stores/hosts.store.ts) for personal machines. An overlapping personal request joins that read. The administrator directory has its own pending request, even on the same connection. No completed list is cached. A successful edit forces a fresh read for the displayed scope. Later callers join that replacement.

[useConnectionRead](../../../../../../packages/legacy/web/app/lib/session/client.ts) also serves recent folders. Changing connections detaches the pending read and rejects late results even when the same client instance reconnects. [Host store tests](../../../../../../packages/legacy/web/test/hosts.store.test.ts) cover scope separation, reconnect and refresh after mutation.

The directory checks for work and machine changes every 15 seconds while connected. A slow request skips the next tick. A mutation replaces the current request immediately, so an older list or group response cannot overwrite the update. Switching servers clears all three collections before reloading permissions. Closing the panel stops the timer. [Directory tests](../../../../../../packages/legacy/web/test/settings/hostDirectory.test.ts) exercise the timer, replacement and reconnect with the same client.

[useRunnerDirectory](../../../../../../packages/legacy/web/app/composables/hosts/useRunnerDirectory.ts) owns editable configurations, personal cloud sessions and the administrative lists. Directory, permission and connection changes retire stale reads. Polls with identical runner IDs keep edits and skip duplicate session lookups. Sessions.vue renders both lists. Remove container and End share a per-session lock through refresh. See [directory tests](../../../../../../packages/legacy/web/test/settings/runnerDirectory.test.ts).
