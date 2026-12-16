# Managed policy editing

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/settings/policy)

![A user without write access cannot submit a policy draft.](architecture.svg)

[usePolicyForm](../../../../../../packages/legacy/web/app/composables/settings/usePolicyForm.ts) uses the same list of thirteen keys for displaying and normalizing multiline rules. [Entries](../../../../../../packages/legacy/web/app/components/settings/policy/Entries.vue) adds known providers and servers or edits free text. A successful save applies the accepted values to fields that still match the submission. A rejected save leaves the draft editable. Test access and the round trip in `test/settings/policy.test.ts`.

[Settings](../../../../../../packages/legacy/web/app/components/settings/Page.vue) determines access to this section using the effective policy already returned with user preferences. It passes that same snapshot to the read-only notice. Readers with organization policy access still request the complete policy and its editor choices. Switching connections replaces the editor.

[Frame](../../../../../../packages/legacy/web/app/components/settings/policy/Frame.vue) owns submission, retry and access. It passes one detached draft to [Sections](../../../../../../packages/legacy/web/app/components/settings/policy/Sections.vue), which orders the headings and binds each independent boolean rule to [UiSettingsToggle](../../../../../../packages/legacy/web/modules/ui/components/layout/settings-toggle/SettingsToggle.vue). Named slots keep the specialized controls next to their switches. Cloud limits follow the cloud switches. The three-state tool deferral choice uses a select so an unset value remains distinct from a forced choice.

[Entries](../../../../../../packages/legacy/web/app/components/settings/policy/Entries.vue) pairs a restriction switch with allowed providers, MCP servers, plugin sources or skills. The form owns the switch and text separately. Turning a restriction off hides its editor and suggestions while retaining its draft.

The form snapshots its flat draft before submission. A successful response refreshes choices and normalizes only untouched fields. Values edited during the request survive for the next save. Any edit clears the saved indicator.

Settings resolves access before opening the policy section. The form uses that access and serializes the initial read, retry and save. Retry fetches choices only when no draft has loaded. The tool deferral selector maps its three choices to null, true and false. UiField labels rule lists, cloud egress and version bounds. [Policy tests](../../../../../../packages/legacy/web/test/settings/policy.test.ts) cover the round trip.

[Policy definitions](../../../../../../packages/legacy/web/app/lib/enterprise/policy.ts) keep the editor and summary in deny, ask, allow order. POLICY_PLUGIN_LISTS binds four plugin fields to the keys used by the request converter. POLICY_CLOUD_LIMITS supplies the per-user and per-group keys to the inputs and both draft conversions. The editable values remain text until submission, when the form rounds them to nonnegative integers. resolvePolicyRows formats client-enforced restrictions for Organization rules and Sessions. Empty restricted lists mean none. False tool deferral means always loaded, while an absent choice has no row.
