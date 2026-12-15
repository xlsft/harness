# Managed policy editing

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/policy)

![A user without write access cannot submit a policy draft.](architecture.svg)

[usePolicyForm](../../../../../../packages/ui/app/composables/settings/usePolicyForm.ts) uses the same list of thirteen keys for displaying and normalizing multiline rules. [Entries](../../../../../../packages/ui/app/components/settings/policy/Entries.vue) adds known providers and servers or edits free text. A successful save replaces the local draft with the accepted policy. A rejected save leaves it editable. Test access and the round trip in `test/settings/policy.test.ts`.
