# Tracker, knowledge and code host connections

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/connections)

![Connection setup and authorization. A server switch retires previous requests before the new directory appears.](architecture.svg)

[Catalog](../../../../../../packages/ui/app/components/settings/connections/Catalog.vue) renders tracker and knowledge connections. Settings keys it by section so changing sections discards the open form and authorization checks. [useConnectionCatalog](../../../../../../packages/ui/app/composables/settings/useConnectionCatalog.ts) groups offerings by scope, keeps saved rows for retired providers and refreshes after a successful change. The knowledge path keeps its query and borrowed credentials when toggled. Only administrators edit company rows. [Row](../../../../../../packages/ui/app/components/settings/connections/Row.vue) emits intent and has no client of its own.

## Scope and add actions

[Group](../../../../../../packages/ui/app/components/settings/connections/Group.vue) renders the named region, heading, description and list shared by code hosts, trackers and knowledge sources. A footer keeps Refresh outside the bordered list. The screen decides which groups exist and whether an administrator can edit them.

[Preset](../../../../../../packages/ui/app/components/settings/provider/Preset.vue) displays the logo, documentation link and Connect action. Code hosting uses separate presets for GitHub App and GitLab. Opening one leaves the other available. The [connection form tests](../../../../../../packages/ui/test/settings/connectionForm.test.ts) exercise both editors together and verify visibility for non-administrators.

## Code host refresh

Local CLI discovery and server accounts load independently. The account branch checks administrator access before listing global connections. Each branch marks its own initial load complete and leaves failures from the other branch visible.

Saving GitLab and deleting a connection share one refresh path. A failed mutation leaves the directory intact. A rejected GitLab draft stays editable. Success clears its credentials, closes the form and retains the selected server URL, even if the subsequent CLI check fails. GitHub registration opens a separate browser workflow.

## Browser authorization

[Connection authorization](../../../../../../packages/ui/app/composables/settings/useConnectionAuthorization.ts) scopes browser sign-in and status checks to each mounted settings page. Changing the active connection or closing the page cancels every scheduled check. A late start response cannot open the old account's URL. A new attempt replaces the previous poll for that row without interrupting other rows.

| Caller | Start and completion |
| --- | --- |
| Trackers and Knowledge | The [tracker store](../../../../../../packages/ui/app/stores/trackers.store.ts) starts OAuth for the selected service and scope. A device flow has an ID to poll. A company flow completes on the server without a local poll. The action posts results or errors to the row. |
| [Code hosts](../../../../../../packages/ui/app/components/settings/connections/CodeHosts.vue) | The [VCS store](../../../../../../packages/ui/app/stores/vcs.store.ts) checks the account and flow together. A successful sign-in, revocation or five-minute timeout triggers a list refresh. Each account has its own pending state. |
| GitHub App registration | The server supplies the manifest and destination. The [browser adapter](../../../../../../packages/ui/modules/platform/github.ts) posts a hidden form in a new tab and removes it even when submission fails. The admin completes installation and refreshes the list manually. |

[Connection actions](../../../../../../packages/ui/app/composables/connections/useConnectionActions.ts) track independent requests by operation and account. A new attempt supersedes a previous one for the same key. Switching connections or disposing the scope aborts the outstanding waits. The caller checks cancellation after each remote response.

## Editing

[Form](../../../../../../packages/ui/app/components/settings/connections/Form.vue) takes the selected provider, capabilities, scope and optional saved connection. Switching the keyed editor creates a fresh draft. [SignIn](../../../../../../packages/ui/app/components/settings/connections/SignIn.vue) renders fields based on the supported methods. Add new provider fields through capabilities and the request builder before adding provider-specific markup.

- Treat saved secrets as write-only. Keep a blank replacement separate from a request to erase a credential.
- A knowledge source can borrow a tracker connection in the same scope. The draft can retain typed values when switching methods. The submitted borrowed connection must omit its own secrets.
- Saving and testing have separate pending states. The list supplies the refresh operation so the form can close after saving.

Run `pnpm exec vitest run test/settings/connectionForm.test.ts test/settings/connectionAuthorization.test.ts test/vcs.test.ts` from the UI package. At phone width, verify that Test, Change, Disable and both removal labels fit. Check OAuth and a borrowed sign-in separately.

Code host creation and removal share one directory write lock through refresh. Repeated submits and delete clicks cannot start overlapping writes. CLI discovery and browser sign-in keep their own lifetimes.

CodeHosts renders one preset and form layout for both providers. Each editor keeps a separate typed draft. Closing one leaves both drafts intact. GitHub delegates registration to browser authorization. A successful GitLab save clears credentials and preserves the instance URL even if the subsequent CLI check fails.

[GitLab](../../../../../../packages/ui/app/components/settings/connections/GitLab.vue) owns the order and input types of the credential fields. It edits only the local draft supplied by CodeHosts. CodeHosts owns the preset descriptions and shared footer.

The tracker store shares pending requests separately for tracker and knowledge catalogs. Explicit refreshes replace a pending read. A connection change retires both readers even when the same transport reconnects. Settings ignore obsolete failures after disconnect.

SignIn resolves options once for tracker and knowledge forms. Page-supplied choices take precedence even when empty. They keep an unlisted saved connection visible. Provider defaults appear only for absent keys. Rendering leaves the draft untouched, including an explicit empty string.

[useCodeHosts](../../../../../../packages/ui/app/composables/settings/useCodeHosts.ts) owns the GitHub and GitLab drafts, CLI discovery and personal and global directories. [useConnectionActions](../../../../../../packages/ui/app/composables/connections/useConnectionActions.ts) replaces overlapping reads per group. CLI and account reads settle independently. A role lookup can start a global query only while the account request is current. GitLab save and removal share a write lock through refresh. Reconnecting clears rows and retires old requests.

[useConnectionForm](../../../../../../packages/ui/app/composables/settings/useConnectionForm.ts) owns the detached tracker or knowledge draft, eligible same-scope lenders and sign-in specification. Saves and draft tests share one request builder. Borrowed sign-in omits personal credentials. Editing a field clears the previous result and retires any pending test. A save refreshes the catalog only on the original connection.

Code host accounts share [SettingsProviderPreset](../../../../../../packages/ui/app/components/settings/provider/Preset.vue) with the catalog. Its actions slot binds each account to its own authorization state. GitHub and GitLab use SettingsProviderForm and compact UiField inputs. [useCodeHosts](../../../../../../packages/ui/app/composables/settings/useCodeHosts.ts) supplies per-editor readiness and pending state. A blank GitLab URL blocks submission. A successful save clears submitted credentials while keeping later edits open. GitHub manifest creation locks only its own form.
