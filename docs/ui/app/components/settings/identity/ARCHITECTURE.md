# Directory and identity forms

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/identity)

![The protocol determines placeholders. Only user input changes an attribute.](architecture.svg)

[LDAP](../../../../../../packages/ui/app/components/settings/identity/Ldap.vue) and [SSO](../../../../../../packages/ui/app/components/settings/identity/Sso.vue) supply individual string models to [Attributes](../../../../../../packages/ui/app/components/settings/identity/Attributes.vue). LDAP keeps its compact field order. OIDC and SAML have distinct claim names and a groups attribute. Read-only access disables each field. Run `pnpm exec vitest run test/settings/identityAttributes.test.ts` to verify defaults and edits.

## Section lifetime

[useIdentitySettings](../../../../../../packages/ui/app/composables/settings/useIdentitySettings.ts) starts the role lookup and section read, resolves write permission and routes notices through a single settings action. Each form has an independent submission lock. LDAP checks share their own lock. [Mappings](../../../../../../packages/ui/app/components/settings/identity/Mappings.vue) uses the section's role options. [Provisioning](../../../../../../packages/ui/app/components/settings/identity/Provisioning.vue) ignores repeated token submissions. Run `pnpm exec vitest run test/settings/identitySettings.test.ts`.

SSO requirement changes keep the entered recovery logins until the server accepts the request. A failed request leaves the notice and draft visible. Only a successful submission refreshes the saved policy. The MFA controls retain their separate update path.
