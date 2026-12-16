# Directory and identity forms

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/legacy/web/app/components/settings/identity)

![Identity providers and access requirements. Provider drafts remain independent of sign-in requirements and recovery accounts.](architecture.svg)

[LdapFields](../../../../../../packages/legacy/web/app/components/settings/identity/LdapFields.vue) and [ProviderFields](../../../../../../packages/legacy/web/app/components/settings/identity/ProviderFields.vue) supply individual string models to [Attributes](../../../../../../packages/legacy/web/app/components/settings/identity/Attributes.vue). LDAP keeps its compact field order. OIDC and SAML have distinct claim names and a groups attribute. Read-only access disables each field. Run `pnpm exec vitest run test/settings/identityAttributes.test.ts` to verify defaults and edits.

[UiField](../../../../../../packages/legacy/web/modules/ui/components/form/field/Field.vue) renders one labeled input or multiline value for attributes and provider details. Compact LDAP fields retain an accessible name without a visible caption. The editor supplies native constraints, password autocomplete and read-only state. It also converts text to scopes, domains and groups before a test or save. The field only edits a string.

## Section lifetime

[useIdentitySettings](../../../../../../packages/legacy/web/app/composables/settings/useIdentitySettings.ts) starts the role lookup and section read, resolves write permission and routes notices through a single settings action. Each form has an independent submission lock. LDAP checks share their own lock. [Mappings](../../../../../../packages/legacy/web/app/components/settings/identity/Mappings.vue) uses the section's role options. [Provisioning](../../../../../../packages/legacy/web/app/components/settings/identity/Provisioning.vue) renders [useScimForm](../../../../../../packages/legacy/web/app/composables/settings/useScimForm.ts), which owns confirmation, the one-time display of a new token and ordered role mappings. Creating or revoking a token refreshes the directory. A token refresh updates only clean rules. Later edits survive a rule save and a new token name survives an earlier creation request. Run `pnpm exec vitest run test/settings/identitySettings.test.ts`.

SSO requirement changes keep the entered recovery logins until the server accepts the request. A failed request leaves the notice and draft visible. Only a successful submission refreshes the saved policy. [UiSettingsToggle](../../../../../../packages/legacy/web/modules/ui/components/layout/settings-toggle/SettingsToggle.vue) exposes the switch name separately from the row caption. LDAP and Require SSO edit drafts until Save. The two MFA switches submit immediately. A refused MFA update restores the previous policy and leaves the SSO draft untouched.

[useSsoSettings](../../../../../../packages/legacy/web/app/composables/settings/useSsoSettings.ts) loads providers, requirements and MFA together on entry and keeps a local copy of the sign-in requirement and recovery logins. Editing a provider reloads the directory and rechecks the requirement only if the draft is clean, since mandatory SSO depends on enabled providers. Saving the requirement verifies the accepted policy without reloading providers or MFA. The editor preserves changes typed while a request is pending.

[LDAP](../../../../../../packages/legacy/web/app/components/settings/identity/Ldap.vue) owns the form, read-only fieldset, test controls and save feedback. It mounts LdapFields only after the shared section read succeeds. A failed read keeps the notice visible and leaves the editor closed. LdapFields edits the required draft model and uses compact UiField controls for bind credentials, search and group names.

LDAP keeps server URLs and recovery logins as editable text in a detached draft. Save, connection tests and user lookups each snapshot lists and role mappings. Both checks share a lock. Saving runs independently and rebuilds the draft from the server response, including the cleared bind password.

## Provider checks and edits

[useSsoProviderForm](../../../../../../packages/legacy/web/app/composables/settings/useSsoProviderForm.ts) copies OIDC and SAML mappings and builds a fresh request on each check or save. Any edit expires the check and its sign-in link. A save adopts server IDs and registration URLs while retaining later edits. Switching providers clears deletion confirmation. The editor asks useSsoSettings to refresh the directory. A response started before a successful requirement save cannot replace its verified logins. [Identity tests](../../../../../../packages/legacy/web/test/settings/identitySettings.test.ts) cover changes while requests are pending.

[ProviderFields](../../../../../../packages/legacy/web/app/components/settings/identity/ProviderFields.vue) receives a required draft while the editor is open. It renders protocol fields, attribute mappings and role rules. Sso renders the optional editor. The provider form owns submission, check results and deletion. Closing the editor removes its inputs.

[useIdentitySettings](../../../../../../packages/legacy/web/app/composables/settings/useIdentitySettings.ts) checks load state and write access before locking each action. [useLdapForm](../../../../../../packages/legacy/web/app/composables/settings/useLdapForm.ts) shares one lock between connection and lookup checks while keeping save feedback independent. SSO save and delete share a single lock. LDAP, SSO and SCIM copy ordered role mappings at draft and request boundaries. LDAP accepts comma-separated values and preserves duplicates. SSO deduplicates lines.
