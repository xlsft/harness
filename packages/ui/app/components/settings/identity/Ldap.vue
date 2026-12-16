<script setup lang="ts">
import { useLdapForm } from '~/composables/settings/useLdapForm'
import { DEFAULT_LDAP_FILTER } from '~/lib/users/types'

const { draft, loaded, saved, test, login, lookup, writable, roles, error, save, saving, check, testing } = useLdapForm()
</script>

<template>
  <UiSettingsSection
    :title="tt('LDAP')"
    :description="tt('Sign in with directory accounts (OpenLDAP, Active Directory). The sign-in page checks the directory; a successful sign-in creates or updates the account here, without a local password.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>
    <form
      v-if="loaded"
      class="flex flex-col"
      @submit.prevent="save"
    >
      <fieldset
        :disabled="!writable"
        class="m-0 flex flex-col border-0 p-0"
      >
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
            class="sm:w-75"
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
            class="sm:w-75"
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

        <UiSettingsRow
          :label="tt('Search account')"
          :description="tt('Bind DN to search users with. Empty: anonymous search.')"
        >
          <div class="flex flex-col gap-2">
            <UiInput
              v-model="draft.bindDn"
              :aria-label="tt('Bind DN')"
              placeholder="cn=harness,ou=services,dc=example,dc=com"
              spellcheck="false"
              size="regular"
              class="w-[300px] bg-default max-sm:w-full"
            />
            <UiInput
              v-model="draft.bindPassword"
              type="password"
              :aria-label="tt('Bind password')"
              autocomplete="new-password"
              :placeholder="draft.bindPasswordSet ? tt('Password set; type to replace') : tt('Bind password')"
              size="regular"
              class="w-[300px] bg-default max-sm:w-full"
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
          <div class="flex flex-col gap-2">
            <UiInput
              v-model="draft.userBaseDn"
              :aria-label="tt('User search base DN')"
              placeholder="ou=people,dc=example,dc=com"
              spellcheck="false"
              size="regular"
              class="w-[300px] bg-default max-sm:w-full"
            />
            <UiInput
              v-model="draft.userFilter"
              :aria-label="tt('User filter')"
              :placeholder="DEFAULT_LDAP_FILTER"
              spellcheck="false"
              size="regular"
              class="w-[300px] bg-default max-sm:w-full font-mono"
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
        <UiSettingsRow
          :label="tt('Groups')"
          :description="tt('Allowed: only its members sign in. Admins: its members become admins, everyone else users.')"
        >
          <div class="flex flex-col gap-2">
            <UiInput
              v-model="draft.allowedGroupDn"
              :aria-label="tt('Allowed group DN')"
              :placeholder="tt('Allowed group DN (optional)')"
              spellcheck="false"
              size="regular"
              class="w-[300px] bg-default max-sm:w-full"
            />
            <UiInput
              v-model="draft.adminGroupDn"
              :aria-label="tt('Admin group DN')"
              :placeholder="tt('Admin group DN (optional)')"
              spellcheck="false"
              size="regular"
              class="w-[300px] bg-default max-sm:w-full"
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
            class="max-w-[420px]"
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
              class="sm:w-75"
            />
          </div>
        </UiSettingsRow>

        <UiSettingsRow
          :label="tt('Test')"
          :description="tt('Uses the form as it is, before saving.')"
        >
          <div class="flex w-[300px] flex-col gap-2 max-sm:w-full">
            <UiButton
              size="sm"
              :disabled="testing"
              class="self-start"
              @click="check('connection')"
            >
              {{ tt('Test connection') }}
            </UiButton>
            <p
              v-if="test"
              role="status"
              class="m-0 text-[11.5px]"
              :class="test.ok ? 'text-toned' : 'text-bad'"
            >
              {{ test.message }}
            </p>
            <div class="flex gap-2">
              <UiInput
                v-model="login"
                :aria-label="tt('Login to look up')"
                :placeholder="tt('Username or email')"
                autocapitalize="none"
                spellcheck="false"
                class="bg-default w-0 min-w-0 flex-1"
                @keydown.enter.prevent="check('user')"
              />
              <UiButton
                size="sm"
                :disabled="testing || !login.trim()"
                @click="check('user')"
              >
                {{ tt('Test user lookup') }}
              </UiButton>
            </div>
            <div
              v-if="lookup"
              role="status"
              class="flex flex-col gap-0.5 text-[11.5px]"
            >
              <span :class="lookup.found && lookup.allowed ? 'text-toned' : 'text-bad'">{{ lookup.message }}</span>
              <template v-if="lookup.found">
                <span class="break-all text-muted">{{ lookup.dn }}</span>
                <span class="text-muted">{{ [lookup.username, lookup.email, lookup.name].filter(Boolean).join(' · ') }}</span>
                <span class="text-muted">{{ roles.label(lookup.role) }} · {{ lookup.userId ? 'has an account here' : 'no account here yet' }}</span>
                <span
                  v-if="lookup.groups.length"
                  class="break-all text-dimmed"
                >{{ lookup.groups.join('; ') }}</span>
              </template>
            </div>
          </div>
        </UiSettingsRow>

        <div class="flex items-center justify-end gap-3 pt-3">
          <span
            v-if="saved"
            role="status"
            class="text-[12px] text-muted"
          >{{ tt('Saved') }}</span>
          <UiButton
            size="md"
            variant="primary"
            type="submit"
            :disabled="saving"
          >
            {{ tt('Save') }}
          </UiButton>
        </div>
      </fieldset>
    </form>
  </UiSettingsSection>
</template>
