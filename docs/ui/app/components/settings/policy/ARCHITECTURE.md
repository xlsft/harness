# Managed policy editing

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/policy)

![A user without write access cannot submit a policy draft.](architecture.svg)

[usePolicyForm](../../../../../../packages/ui/app/composables/settings/usePolicyForm.ts) uses the same list of thirteen keys for displaying and normalizing multiline rules. [Entries](../../../../../../packages/ui/app/components/settings/policy/Entries.vue) adds known providers and servers or edits free text. A successful save replaces the local draft with the accepted policy. A rejected save leaves it editable. Test access and the round trip in `test/settings/policy.test.ts`.

[Settings](../../../../../../packages/ui/app/components/settings/Page.vue) determines access to this section using the effective policy already returned with user preferences. It passes that same snapshot to the read-only notice. Readers with organization policy access still request the complete policy and its editor choices. Switching connections replaces the editor.

[Frame](../../../../../../packages/ui/app/components/settings/policy/Frame.vue) binds each boolean rule to [UiSettingsToggle](../../../../../../packages/ui/modules/ui/components/layout/settings-toggle/SettingsToggle.vue). The editor decides whether a user can change the rule and when an allow list appears. Hiding the list leaves its draft intact. The three-state tool deferral choice uses a select so an unset value remains distinct from a forced choice.

[Entries](../../../../../../packages/ui/app/components/settings/policy/Entries.vue) pairs a restriction switch with allowed providers, MCP servers, plugin sources or skills. The form owns the switch and text separately. Turning a restriction off hides its editor and suggestions while retaining its draft.

The form snapshots its flat draft before submission. A successful response refreshes choices and normalizes only untouched fields. Values edited during the request survive for the next save. Any edit clears the saved indicator.

Settings resolves access before opening the policy section. The form uses that access and serializes the initial read, retry and save. Retry fetches choices only when no draft has loaded. The tool deferral selector maps its three choices to null, true and false. UiField labels rule lists, cloud egress and version bounds. [Policy tests](../../../../../../packages/ui/test/settings/policy.test.ts) cover the round trip.

[Policy definitions](../../../../../../packages/ui/app/lib/enterprise/policy.ts) keep the editor and summary in deny, ask, allow order. POLICY_PLUGIN_LISTS binds four plugin fields to the keys used by the request converter. resolvePolicyRows formats client-enforced restrictions for Organization rules and Sessions. Empty restricted lists mean none. False tool deferral means always loaded, while an absent choice has no row.
