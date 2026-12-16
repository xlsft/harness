# Tracker, knowledge and code host connections

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/settings/connections)

![Connection setup and authorization. A server switch retires previous requests before the new directory appears.](architecture.svg)

[Catalog](../../../../../../packages/legacy/web/app/components/settings/connections/Catalog.vue) renders tracker and knowledge connections. Settings keys it by section so changing sections discards the open form and authorization checks. [useConnectionCatalog](../../../../../../packages/legacy/web/app/composables/settings/useConnectionCatalog.ts) groups offerings by scope, keeps saved rows for retired providers and refreshes after a successful change. The knowledge path keeps its query and borrowed credentials when toggled. Only administrators edit company rows. [Row](../../../../../../packages/legacy/web/app/components/settings/connections/Row.vue) emits intent and has no client of its own.

## Scope and add actions

[Group](../../../../../../packages/legacy/web/app/components/settings/connections/Group.vue) renders the named region, heading, description and list shared by code hosts, trackers and knowledge sources. A footer keeps Refresh outside the bordered list. The screen decides which groups exist and whether an administrator can edit them.

[Preset](../../../../../../packages/legacy/web/app/components/settings/provider/Preset.vue) displays the logo, documentation link and Connect action. Code hosting uses separate presets for GitHub App and GitLab. Opening one leaves the other available. The [connection form tests](../../../../../../packages/legacy/web/test/settings/connectionForm.test.ts) exercise both editors together and verify visibility for non-administrators.

## Code host refresh

Local CLI discovery and server accounts load independently. The account branch checks administrator access before listing global connections. Each branch marks its own initial load complete and leaves failures from the other branch visible.

The [VCS store](../../../../../../packages/legacy/web/app/stores/vcs.store.ts) binds AgentService.getVcsStatus for installed CLI tools and [VcsService](../../../../../../packages/legacy/web/app/gen/harness/vcs/v1/vcs_pb.ts) for server connections. The personal list uses `connectionId` and the administrator list uses `id`. Views derive labels from the provider and authorization enums. The GitLab draft uses PutConnectionRequest and the GitHub draft uses GetGitHubAppManifestRequest. The browser posts the returned `manifestJson` directly.

Saving GitLab and deleting a connection share one refresh path. A failed mutation leaves the directory intact. A rejected GitLab draft stays editable. Success clears its credentials, closes the form and retains the selected server URL, even if the subsequent CLI check fails. GitHub registration opens a separate browser workflow.

## Browser authorization

[Connection authorization](../../../../../../packages/legacy/web/app/composables/settings/useConnectionAuthorization.ts) scopes browser sign-in and status checks to each mounted settings page. Changing the active connection or closing the page cancels every scheduled check. A late start response cannot open the old account's URL. A new attempt replaces the previous poll for that row without interrupting other rows. Starting tracker or knowledge authorization also retires any test of that row’s previous credentials, so a delayed test cannot replace the authorization result.

| Caller | Start and completion |
| --- | --- |
| Trackers and Knowledge | The [tracker store](../../../../../../packages/legacy/web/app/stores/trackers.store.ts) starts OAuth for the selected service and scope. A device flow has an ID to poll. A company flow completes on the server without a local poll. The action posts results or errors to the row. |
| [Code hosts](../../../../../../packages/legacy/web/app/components/settings/connections/CodeHosts.vue) | The [VCS store](../../../../../../packages/legacy/web/app/stores/vcs.store.ts) checks the account and flow together. A successful sign-in, revocation or five-minute timeout triggers a list refresh. Each account has its own pending state. |
| GitHub App registration | The server supplies the manifest and destination. The [browser adapter](../../../../../../packages/legacy/web/modules/platform/github.ts) posts a hidden form in a new tab and removes it even when submission fails. The admin completes installation and refreshes the list manually. |

[Connection actions](../../../../../../packages/legacy/web/app/composables/connections/useConnectionActions.ts) track independent requests by operation and account. A new attempt supersedes a previous one for the same key. Switching connections or disposing the scope aborts the outstanding waits. The caller checks cancellation after each remote response.

## Editing

[Form](../../../../../../packages/legacy/web/app/components/settings/connections/Form.vue) takes the selected provider, capabilities, scope and optional saved connection. Switching the keyed editor creates a fresh draft. [SignIn](../../../../../../packages/legacy/web/app/components/settings/connections/SignIn.vue) renders fields based on the supported methods. Add new provider fields through capabilities and the request builder before adding provider-specific markup.

- Treat saved secrets as write-only. Keep a blank replacement separate from a request to erase a credential.
- A knowledge source can borrow a tracker connection in the same scope. The draft can retain typed values when switching methods. The submitted borrowed connection must omit its own secrets.
- Saving and testing have separate pending states. The list supplies the refresh operation so the form can close after saving.

[useConnectionForm](../../../../../../packages/legacy/web/app/composables/settings/useConnectionForm.ts) builds the save and test requests. Editing a field cancels a pending test and clears the previous result. Explicit option choices take precedence over provider defaults. Rendering preserves an unlisted saved connection and an explicit empty string.

[useCodeHostForms](../../../../../../packages/legacy/web/app/composables/settings/useCodeHostForms.ts) owns both presets and their drafts. Closing an editor does not erase its draft. [Draft retention](../../../../inactive-actions.md) on cancellation or a server switch remains a product decision. GitHub registration locks only its own form. [GitLab](../../../../../../packages/legacy/web/app/components/settings/connections/GitLab.vue) binds credential fields to the local draft. A blank server URL blocks submission. If a user edits fields during a save, success clears the submitted credentials and keeps later edits open.

## Directory lifetime

[useConnectionDirectory](../../../../../../packages/legacy/web/app/composables/settings/useConnectionDirectory.ts) scopes requests to the mounted page and server revision. A refresh replaces the previous read for each group. A successful write holds its lock through refresh. A server change releases locks and resets the directory before reloading. Late responses cannot trigger follow-up requests after the page closes.

- [useCodeHosts](../../../../../../packages/legacy/web/app/composables/settings/useCodeHosts.ts) reads CLI tools and accounts independently. GitLab creation and code host removal share the global write lock.
- Tracker and knowledge rows lock changes per row. Switching servers retires removal confirmation. Selection belongs to the catalog view. The tracker store shares pending reads with issue editors until a forced refresh replaces them.

Run `pnpm exec vitest run test/settings/connectionForm.test.ts test/settings/connectionAuthorization.test.ts test/trackers.store.test.ts test/vcs.test.ts` from the UI package. At phone width, verify that Test, Change, Disable and both removal labels fit. Check OAuth and a borrowed sign-in separately.
