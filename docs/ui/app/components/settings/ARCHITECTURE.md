# Settings

[UI architecture](../../../ARCHITECTURE.md) · [Source directory](../../../../../packages/legacy/web/app/components/settings)

![Settings delegates policy, access, role refresh and preference updates to their owners.](architecture.svg)

[Page](../../../../../packages/legacy/web/app/components/settings/Page.vue) renders the selected section. Usage, the [user directory](users/ARCHITECTURE.md) and policy are keyed by connection version. Remounting the whole page would also discard unrelated form drafts.

## Choose the update boundary

| Owner | What changes together | What stays independent |
| --- | --- | --- |
| [Identity](identity/ARCHITECTURE.md) | Each sign-in form checks access and initial loading before submission. | Testing, provisioning and saving have separate locks. |
| [Managed policy](policy/ARCHITECTURE.md) | Page supplies the effective policy. The editor copies rule lists before editing. | Editing a draft leaves the displayed policy intact. |
| [Sessions](sessions/ARCHITECTURE.md) | Concurrent sections share one read. Five agent limits form a single patch. | Each scalar preference can fail without rolling back another field. |
| [Providers](models/ARCHITECTURE.md) | Model and search views reuse connection reads. | Refreshing connections leaves the preset list available. |
| [Imports](import/ARCHITECTURE.md) | A run owns one handle and its progress. | Each source builds its own payload and decides what to refresh. |

## Adding a setting

1. Decide whether the value follows the account, device or browser. For server values, read and update through the owning domain store. For browser preferences, see [view choices](../../../../../packages/legacy/web/app/composables/settings/useViewChoice.ts) and [pinned keys](../../../../../packages/legacy/web/app/composables/settings/usePinnedKeys.ts).
2. Initialize a local draft from a snapshot. Clone nested fields that the user can edit. Preserve the difference between an absent field and an explicit empty value when building the request.
3. Compose existing [settings layouts](../../../../../packages/legacy/web/modules/ui/components/layout) with shared inputs. Use [useFormSubmission](../../../../../packages/legacy/web/app/composables/forms/useFormSubmission.ts) to guard concurrent submissions and expose errors. Keep independent operations such as testing and saving separate.
4. Exercise read-only access, failed submission, retry and switching servers while data is pending.

[Provider connections](connections/ARCHITECTURE.md) show how two features share an editor. [Imports](import/ARCHITECTURE.md) show how a preview can expire before submission.

Run `pnpm exec vitest run test/settings` from the UI package.

## Shared fields and provider editors

[SettingsToggle](../../../../../packages/legacy/web/modules/ui/components/layout/settings-toggle/SettingsToggle.vue) uses the row label as the switch's accessible name. The owner chooses where to store the value. [Screen reader mode](../../../../../packages/legacy/web/app/components/settings/appearance/Frame.vue) and [automatic reading](../../../../../packages/legacy/web/app/components/settings/speech/Kind.vue) stay in this browser. [Remote starts](../../../../../packages/legacy/web/app/components/settings/hosts/Remote.vue) changes the device snapshot and respects managed policy. A change to automatic reading never sends a provider update. See the [speech tests](../../../../../packages/legacy/web/test/settings/modelForms.test.ts) and [remote policy tests](../../../../../packages/legacy/web/test/settings/remoteFolders.test.ts).

Policy, LDAP and SSO bind multiline configuration to [UiTextarea](../../../modules/ui/ARCHITECTURE.md). The control supplies monospace text, focus treatment and vertical resizing. Keep line splitting, secret handling and request construction in the owning form. [Provider cards](models/ARCHITECTURE.md) give credentials and balance estimates separate editing lifetimes.

## Session settings

[Session settings](../../../../../packages/legacy/web/app/components/settings/sessions/Frame.vue) groups the managed policy and new-session defaults in separate named sections. The policy section appears only when active. Worktree changes go to [browser defaults](../../../../../packages/legacy/web/app/composables/session/useSessionDefaults.ts). Notifications go to the session store's device settings.

[Hooks](../../../../../packages/legacy/web/app/components/settings/sessions/Hooks.vue) keeps the configured hooks in a semantic list. Each item uses a wide settings row with command and source details in the description slot. Changing the account preference affects all machines. Trusting a hook updates this device and refreshes the list. Verify these boundaries in `test/settings/session.test.ts`.

## Device settings

[Remote starts](../../../../../packages/legacy/web/app/components/settings/hosts/Remote.vue), [notifications](../../../../../packages/legacy/web/app/components/settings/sessions/Frame.vue), [local image selection](../../../../../packages/legacy/web/app/components/settings/models/Images.vue) and [appearance](../../../../../packages/legacy/web/app/composables/settings/useDeviceSettings.ts) share the [session store](../../../../../packages/legacy/web/app/stores/session.store.ts) snapshot. The [device store](../../../../../packages/legacy/web/app/stores/device.store.ts) preserves its read API by refreshing this snapshot and returning a separate copy. A read spanning a client replacement rejects.

1. Opening Remote starts requests a refresh. Later device events update the mounted switch through the same snapshot.
2. Managed policy can disable the switch while preserving the machine's stored choice.
3. The switch writes only `allowRemoteStarts`. The store owns the result and the form reports a failure. Chat destinations and account identities retain their own loading and editing state.

Run `pnpm exec vitest run test/settings/deviceSnapshot.test.ts test/settings/remoteFolders.test.ts test/settings/session.test.ts` from the UI package. Check snapshot replacement, policy masking and field presence.

## Provider connection forms

[Connect](../../../../../packages/legacy/web/app/components/settings/provider/Connect.vue) translates presets and custom SearXNG fields into a provider draft. [Form](../../../../../packages/legacy/web/app/components/settings/provider/Form.vue) owns the shared controls and blocks invalid or repeated submissions. Local model servers and classifiers require global scope. Local search may be personal. Cloud credential choices depend on scope. Keep protocol editing and write-only secrets in the [custom model editor](../../../../../packages/legacy/web/app/components/settings/models/Custom.vue). Exercise these distinctions in `test/settingsProvider.test.ts`.

## Display a one-time value

[Secret](../../../../../packages/legacy/web/app/components/settings/Secret.vue) renders a generated password, provisioning token or machine token. Its caller owns the value and clears it on Done. [useCopyText](../../../../../packages/legacy/web/app/composables/platform/useCopyText.ts) copies the current prop and reports a generic failure. Machine tokens use the full row and confirm a successful copy. Users and provisioning retain their own instructions. Keep secrets out of notifications and persistent form state. Run `pnpm exec vitest run test/settings/clipboard.test.ts`.

## Permission lifetime

The [access store](../../../../../packages/legacy/web/app/stores/access.store.ts) shares one permission read and its cleanup among concurrent consumers. Disconnecting retires pending permission and role reads together, even if the next connection reuses the client. A late reply cannot restore old grants or start the legacy admin lookup. See the [reconnect test](../../../../../packages/legacy/web/test/access.store.test.ts).

## Speech choices

[Speech choices](../../../../../packages/legacy/web/app/components/settings/speech/Kind.vue) share one row for synced and device providers, model, language and voice. Provider changes reset model and voice in the selected scope. Other edits replace the active choice while keeping its remaining values. Speed stays beside the preview. See [the form tests](../../../../../packages/legacy/web/test/settings/modelForms.test.ts).

## Computer access

[Computer use](../../../../../packages/legacy/web/app/components/settings/computer/Frame.vue) sends device-local changes through the [device store](../../../../../packages/legacy/web/app/stores/device.store.ts). [UiSettingsToggle](../../../../../packages/legacy/web/modules/ui/components/layout/settings-toggle/SettingsToggle.vue) displays each warning and names the action separately from the app. The frame owns the save lock and refreshes OS permissions on focus.

Changing the speech provider or model retires pending voice discovery. The selected provider's bundled voices remain available if discovery fails. A response from a previous selection cannot overwrite the current choices.

## Section guides

- [Audit filters and pagination](audit/ARCHITECTURE.md)
- [Theme and size choices](appearance/ARCHITECTURE.md)
- [Diagnostics and release checks](about/ARCHITECTURE.md)
- [Device permissions and profiles](computer/ARCHITECTURE.md)
- [Speech providers and voices](speech/ARCHITECTURE.md)

## Device theme

An existing device theme takes precedence on first load. An unset device inherits the current browser selection. [Theme synchronization](../../../../../packages/legacy/web/app/composables/settings/useDeviceSettings.ts) publishes later browser changes through the same write path and applies external changes without echoing them to the client. The [device theme tests](../../../../../packages/legacy/web/test/settings/deviceTheme.test.ts) cover initialization, disposal and both directions.

## External commands

About supplies release, project and author destinations. The panel keeps release selection and row layout local. See [external destinations](../app/ARCHITECTURE.md#external-destinations) for the host behavior.

[useSettingsNavigation](../../../../../packages/legacy/web/app/composables/settings/useSettingsNavigation.ts) projects one permission-filtered catalog into grouped desktop search and the complete mobile menu. It preserves deep links while access loads, scopes managed policy reads to the current connection and host, and stops pending work on dismissal. [useSettingsModal](../../../../../packages/legacy/web/app/composables/settings/useSettingsModal.ts) owns URL history.
