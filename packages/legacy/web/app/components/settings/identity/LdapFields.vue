<script setup lang="ts">
import type { LdapDraft } from '~/composables/settings/useLdapForm'
import { DEFAULT_LDAP_FILTER } from '~/lib/users/types'

const draft = defineModel<LdapDraft>({ required: true })
</script>

<template>
  <UiSettingsToggle
    v-model="draft.enabled"
    :label="tt('LDAP sign-in')"
    :description="tt('Off: only local accounts sign in.')"
    :toggle-label="tt('Enable LDAP sign-in')"
  />

  <UiSettingsRow
    :label="tt('Servers')"
    :description="tt('ldap:// or ldaps:// URLs, one per line, tried in order.')"
  >
    <UiTextarea
      v-model="draft.urls"
      :aria-label="tt('LDAP server URLs')"
      placeholder="ldaps://ldap.example.com"
      spellcheck="false"
      size="sm"
      class="shrink-0 sm:w-75"
    />
  </UiSettingsRow>
  <UiSettingsToggle
    v-model="draft.startTls"
    :label="tt('StartTLS')"
    :description="tt('Upgrade ldap:// connections to TLS.')"
    :toggle-label="tt('Use StartTLS')"
  />
  <UiSettingsRow
    :label="tt('CA certificate')"
    :description="tt('PEM, for a private CA. Empty: the system roots.')"
  >
    <UiTextarea
      v-model="draft.caCert"
      :aria-label="tt('CA certificate')"
      placeholder="-----BEGIN CERTIFICATE-----"
      spellcheck="false"
      size="sm"
      class="shrink-0 sm:w-75"
    />
  </UiSettingsRow>
  <UiSettingsToggle
    v-model="draft.skipVerify"
    :label="tt('Skip certificate check')"
    :description="tt('Accepts any server certificate.')"
    :toggle-label="tt('Skip certificate verification')"
  />
  <UiNotice
    v-if="draft.skipVerify"
    variant="error"
    appearance="outline"
    class="mb-2"
  >
    {{ tt('Insecure: anyone between this server and the directory can read passwords. Use it only to test, then add the CA certificate instead.') }}
  </UiNotice>

  <h3 class="mt-6 text-[13px] font-semibold text-strong">
    {{ tt('Directory lookup') }}
  </h3>
  <p class="set-sub">
    {{ tt('Choose how Harness finds a person and reads their profile when they sign in.') }}
  </p>
  <UiSettingsRow
    :label="tt('Search account')"
    :description="tt('Bind DN to search users with. Empty: anonymous search.')"
  >
    <div class="flex w-75 shrink-0 flex-col gap-2 max-sm:w-full">
      <UiField
        v-model="draft.bindDn"
        compact
        :label="tt('Bind DN')"
        placeholder="cn=harness,ou=services,dc=example,dc=com"
        spellcheck="false"
      />
      <UiField
        v-model="draft.bindPassword"
        compact
        type="password"
        :label="tt('Bind password')"
        autocomplete="new-password"
        :placeholder="draft.bindPasswordSet ? tt('Password set; type to replace') : tt('Bind password')"
      />
      <label
        v-if="draft.bindPasswordSet"
        class="flex items-center gap-2 text-[11.5px] text-muted"
      >
        <input
          v-model="draft.clearBindPassword"
          type="checkbox"
        >{{ tt('Remove the stored password') }}
      </label>
    </div>
  </UiSettingsRow>
  <UiSettingsRow
    :label="tt('User search')"
    :description="tt('Base DN and filter; {0} is the login, escaped.', ['{' + '{username}' + '}'])"
  >
    <div class="flex w-75 shrink-0 flex-col gap-2 max-sm:w-full">
      <UiField
        v-model="draft.userBaseDn"
        compact
        :label="tt('User search base DN')"
        placeholder="ou=people,dc=example,dc=com"
        spellcheck="false"
      />
      <UiField
        v-model="draft.userFilter"
        compact
        :label="tt('User filter')"
        :placeholder="DEFAULT_LDAP_FILTER"
        spellcheck="false"
        class="font-mono"
      />
    </div>
  </UiSettingsRow>
  <UiSettingsRow
    :label="tt('Attributes')"
    :description="tt('Username, email and display name (AD: sAMAccountName, mail, displayName).')"
  >
    <SettingsIdentityAttributes
      v-model:username="draft.usernameAttribute"
      v-model:email="draft.emailAttribute"
      v-model:name="draft.nameAttribute"
    />
  </UiSettingsRow>
  <h3 class="mt-6 text-[13px] font-semibold text-strong">
    {{ tt('Account access') }}
  </h3>
  <p class="set-sub">
    {{ tt('Choose who can sign in and which role each group receives.') }}
  </p>
  <UiSettingsRow
    :label="tt('Groups')"
    :description="tt('Allowed: only its members sign in. Admins: its members become admins, everyone else users.')"
  >
    <div class="flex w-75 shrink-0 flex-col gap-2 max-sm:w-full">
      <UiField
        v-model="draft.allowedGroupDn"
        compact
        :label="tt('Allowed group DN')"
        :placeholder="tt('Allowed group DN (optional)')"
        spellcheck="false"
      />
      <UiField
        v-model="draft.adminGroupDn"
        compact
        :label="tt('Admin group DN')"
        :placeholder="tt('Admin group DN (optional)')"
        spellcheck="false"
      />
    </div>
  </UiSettingsRow>
  <UiSettingsRow
    :label="tt('Group to role rules')"
    :description="tt('Group DN to role, re-checked at every sign-in; the admin group goes first. First match wins, no match is a plain user. Empty: roles are managed in Users.')"
  >
    <SettingsIdentityMappings
      v-model="draft.roleMappings"
      placeholder="cn=auditors,ou=groups,dc=example,dc=com"
      class="max-w-105"
    />
  </UiSettingsRow>
  <UiSettingsToggle
    v-model="draft.autoCreateUsers"
    :label="tt('Create accounts')"
    :description="tt('On first sign-in. Off: add directory users under Users first.')"
    :toggle-label="tt('Create accounts on first sign-in')"
  />
  <UiSettingsRow
    :label="tt('Local accounts')"
    :description="tt('Who may still sign in with a local password.')"
  >
    <div class="flex flex-col gap-2">
      <UiSelect
        v-model="draft.localLogin"
        :aria-label="tt('Local accounts')"
        :options="[{ value: 'fallback', label: 'Everyone, when the directory refuses' }, { value: 'break_glass', label: 'Only the break-glass admins below' }]"
      />
      <UiTextarea
        v-if="draft.localLogin === 'break_glass'"
        v-model="draft.breakGlassLogins"
        :aria-label="tt('Break-glass logins')"
        :placeholder="tt('Usernames or emails, one per line')"
        spellcheck="false"
        size="sm"
        class="shrink-0 sm:w-75"
      />
    </div>
  </UiSettingsRow>
</template>
