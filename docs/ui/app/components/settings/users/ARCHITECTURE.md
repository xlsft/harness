# User directory

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/settings/users)

![User directory and account actions. Account selection belongs to one server. Changing servers remounts the directory.](architecture.svg)

[Settings](../../../../../../packages/legacy/web/app/components/settings/Page.vue) checks access on the active connection and remounts [Frame](../../../../../../packages/legacy/web/app/components/settings/users/Frame.vue) when the server changes. An account ID alone cannot distinguish records on different servers.

[Connections](../../../../../../packages/legacy/web/app/components/settings/users/Connections.vue) renders the expanded account. [useUserConnections](../../../../../../packages/legacy/web/app/composables/users/useUserConnections.ts) tracks the account ID and disabled flag. Both affect which sessions are valid. The [users store](../../../../../../packages/legacy/web/app/stores/users.store.ts) resolves one [AdminService](../../../../../../packages/legacy/web/app/gen/harness/auth/v1/admin_pb.ts) client for both reads. The panel consumes generated devices and personal providers directly. Password reset, deletion and revocation use generated request fields on the current connection.

A revocation refreshes sessions. Removing a provider refreshes providers. Keep the request revision check on both sides of follow-up reads. Switching accounts or disposing the scope invalidates outstanding results.

Run `pnpm exec vitest run test/settings/userConnections.test.ts test/settings/userServer.test.ts` from the UI package. Include a server switch to an account without directory access.

## Refresh group and role directories

[Roles](../../../../../../packages/legacy/web/app/components/settings/users/Roles.vue) shares selection, confirmation and refresh with Groups through [useDirectoryEditor](../../../../../../packages/legacy/web/app/composables/users/useDirectoryEditor.ts). The editor starts the initial read on mount and reloads after successful changes. Each component supplies a paired read and applies both results together. Only the latest read can update a mounted editor. Closing Roles during its initial access check skips the subsequent requests for roles and permissions.

After a mutation [useRoles](../../../../../../packages/legacy/web/app/composables/users/useRoles.ts) asks the [access store](../../../../../../packages/legacy/web/app/stores/access.store.ts) for one fresh read. The editor gets the server's exact rows or an error. Pickers reuse this read and retain built-in options if the directory is empty or unavailable. A response from before the mutation cannot replace its result. Run `pnpm exec vitest run test/access.store.test.ts test/settings/roleEditor.test.ts`.

## Expand an account, group or role

[UiDisclosureRow](../../../../../../packages/legacy/web/modules/ui/components/layout/disclosure-row/DisclosureRow.vue) renders a native button, the expansion indicator and the details only while expanded. Put noninteractive labels in the summary slot and editor controls in the default slot. [useDirectorySelection](../../../../../../packages/legacy/web/app/composables/users/useDirectorySelection.ts) keeps one expanded ID per list and clears confirmation whenever a row opens or closes.

- The account action controller clears the password draft and pending confirmation on every toggle. Closing a row disposes its connections reader.
- [Groups](../../../../../../packages/legacy/web/app/components/settings/users/Groups.vue) selects a group independently of the account above it.
- [Roles](../../../../../../packages/legacy/web/app/components/settings/users/Roles.vue) copies permissions before editing. Collapsing the temporary new role removes it from the list.

Run `pnpm exec vitest run modules/ui/components/layout/disclosure-row test/settings/userServer.test.ts test/settings/roleEditor.test.ts`.

## Edit spend limits

[Quota](../../../../../../packages/legacy/web/app/components/settings/users/Quota.vue) defines the daily and monthly fields once for user, group and role editors. The same keys drive initial values, dirty checks and the update payload. [Groups](../../../../../../packages/legacy/web/app/components/settings/users/Groups.vue) uses the same [amount parser and formatter](../../../../../../packages/legacy/web/app/lib/enterprise/types.ts) for a session budget. A blank field clears the override. Zero remains an explicit limit. An invalid amount blocks the write and leaves the draft available for correction. See the [quota form test](../../../../../../packages/legacy/web/test/settings/quota.test.ts).

Account creation uses a submission lock. Failed requests keep the draft available for retry. A completed request refreshes the directory and closes only the submitted draft. Cancelling and opening a replacement while the first request is pending preserves the replacement.

[Fields](../../../../../../packages/legacy/web/app/components/settings/users/Fields.vue) binds UiField controls to the creator’s NewUser draft and reads role choices from the shared directory. It owns the username pattern, LDAP requirement and visibility of the local password field. Creation and reset use the same minimum password length.

Missing role and group limits share a stable empty value. Rendering a save error leaves the first quota draft intact for correction or retry.

Changing rows expires deletion confirmation. A late save cannot reopen a dismissed role and a deletion leaves another selection intact. Rejected edits leave the directory untouched. A confirmed membership edit still notifies the user list when the subsequent group refresh fails. Role and group limits share one dispatcher. Quota owns amount editing and validation.

Group creation holds a submission lock through directory refresh. Users can type the next group name during that request. Completion clears only the submitted name.

## Account actions

[useUserActions](../../../../../../packages/legacy/web/app/composables/users/useUserActions.ts) serializes writes per account. Each account action uses the same key for its confirmation label and execution guard. Enabling an account takes one click. Role and status changes patch directory rows. Creation, deletion and MFA reset reload the active search. A delayed reset clears only its original password draft. Deletion closes only the affected account. The directory retains ownership of filtering and pagination.

[useUserActions](../../../../../../packages/legacy/web/app/composables/users/useUserActions.ts) starts role and account reads together, derives row permissions and submits a detached creation snapshot. An open creation form hides when write permission disappears. [useUserDirectory](../../../../../../packages/legacy/web/app/composables/users/useUserDirectory.ts) shares reads for the current query. Search changes retire the previous request immediately. Accepted role and status changes override matching rows of an older pending read without changing which users match. Creation, deletion, MFA reset and membership changes force a fresh search.

UiField binds the role name and description to a detached RoleInput. [Role editor tests](../../../../../../packages/legacy/web/test/settings/roleEditor.test.ts) cover selection during saves. [Group tests](../../../../../../packages/legacy/web/test/settings/quota.test.ts) exercise confirmation and refresh after membership changes.

[Groups](../../../../../../packages/legacy/web/app/components/settings/users/Groups.vue) applies only the newest directory and quota read. A refresh replaces the session budget only while the field matches the previous snapshot. An accepted budget normalizes the submitted text if no further input has arrived.

## Directory and identity mutations

The [enterprise store](../../../../../../packages/legacy/web/app/stores/enterprise.store.ts) resolves the active generated service for each write. Group and role deletion, SCIM revocation, SSO removal, quota updates, authenticator enrollment and reset take protobuf request objects. The form owns its request and refreshes its directory after acceptance. Clearing the session budget omits the amount. The [enterprise tests](../../../../../../packages/legacy/web/test/enterprise.test.ts) exercise these semantics through Connect across server switches.
