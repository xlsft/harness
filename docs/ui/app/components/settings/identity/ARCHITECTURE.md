# Directory and identity forms

[UI architecture](../../../../ARCHITECTURE.md) · [Source directory](../../../../../../packages/ui/app/components/settings/identity)

![The protocol determines placeholders. Only user input changes an attribute.](architecture.svg)

[LDAP](../../../../../../packages/ui/app/components/settings/identity/Ldap.vue) and [SSO](../../../../../../packages/ui/app/components/settings/identity/Sso.vue) supply individual string models to [Attributes](../../../../../../packages/ui/app/components/settings/identity/Attributes.vue). LDAP keeps its compact field order. OIDC and SAML have distinct claim names and a groups attribute. Read-only access disables each field. Run `pnpm exec vitest run test/settings/identityAttributes.test.ts` to verify defaults and edits.
