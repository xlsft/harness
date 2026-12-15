# Tracker, knowledge and code host connections

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/connections)

![Trackers or Knowledge coordinates Row.vue, Form.vue, Form.vue and SignIn.vue. The list owns authorization and refresh. A borrowed sign-in omits personal secrets.](architecture.svg)

[Trackers](../../../../../../packages/ui/app/components/settings/connections/Trackers.vue) and [Knowledge](../../../../../../packages/ui/app/components/settings/connections/Knowledge.vue) group providers by scope. Each list owns enablement, removal confirmation and refresh. The list chooses the service for sign-in and testing by saved ID. They pass presentation data and the permission decision to [Row](../../../../../../packages/ui/app/components/settings/connections/Row.vue). A row emits user intent and has no client of its own.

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
