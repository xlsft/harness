<script setup lang="ts">
import { useLdapForm } from '~/composables/settings/useLdapForm'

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
        <SettingsIdentityLdapFields v-model="draft" />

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
