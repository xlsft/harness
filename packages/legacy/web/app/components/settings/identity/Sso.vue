<script setup lang="ts">
import { useSsoSettings } from '~/composables/settings/useSsoSettings'
import { emptySsoProvider } from '~/lib/enterprise/types'

const {
  providers, form, result, confirming, edit, change, changing, test, testing,
  roles, roleIds, writable, loading, error, settings, saveSettings, savingSettings,
  savingMfa, mfaPolicy, saveMfa, toggleMfaRole
} = useSsoSettings()
const choosing = ref(false)
const PROTOCOLS = [
  { id: 'oidc', label: tt('OpenID Connect (OIDC)') },
  { id: 'saml', label: tt('SAML') }
] as const
</script>

<template>
  <UiSettingsSection
    :title="tt('Single sign-on')"
    :description="tt('Let your team use one company login for the web, desktop and command line. Connect an OIDC or SAML provider.')"
  >
    <UiNotice
      v-if="error && !form"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <SettingsLoader v-if="loading" />
    <template v-else>
      <div class="mt-2 mb-6 flex flex-col gap-3">
        <div class="flex items-center justify-between gap-3">
          <div>
            <h3 class="text-[13px] font-semibold text-strong">
              {{ tt('Providers') }}
            </h3>
            <p class="set-desc mt-1">
              {{ tt('Choose which sign-in options appear on the login screen.') }}
            </p>
          </div>
          <SettingsAddButton
            v-if="writable"
            :label="tt('Add provider')"
            @click="choosing = true"
          />
        </div>
        <SettingsProviderTile
          v-for="p in providers"
          :key="p.id"
          :name="p.name"
          :dim="!p.enabled"
          @click="edit(p)"
        >
          {{ p.protocol.toUpperCase() }} · {{ p.enabled ? tt('Enabled') : tt('Disabled') }}
        </SettingsProviderTile>
        <p
          v-if="!providers.length && !error"
          class="set-tile m-0 p-5 text-center text-[12.5px] text-muted"
        >
          {{ tt('No providers connected.') }}
        </p>
      </div>
      <SettingsAddDialog
        v-if="choosing && writable && !form"
        :title="tt('Add provider')"
        @close="choosing = false"
      >
        <SettingsProviderEntry
          v-for="protocol in PROTOCOLS"
          :key="protocol.id"
          :name="protocol.label"
          @click="choosing = false; edit(emptySsoProvider(protocol.id))"
        />
      </SettingsAddDialog>
      <SettingsAddDialog
        v-if="form"
        :title="form.id ? form.name : form.protocol === 'oidc' ? tt('Add OIDC provider') : tt('Add SAML provider')"
        :back="!form.id"
        :busy="changing || testing"
        :error="error"
        @back="edit(); choosing = true"
        @close="edit()"
      >
        <form
          class="flex flex-col gap-3"
          :aria-label="`${form.protocol.toUpperCase()} provider`"
          @submit.prevent="change('save')"
        >
          <SettingsIdentityProviderFields
            v-model="form"
            :writable="writable"
          />

          <div
            v-if="result"
            role="status"
            class="flex flex-col gap-1 border px-3 py-2 text-[12px]"
            :class="result.ok ? 'border-ok' : 'border-bad'"
          >
            <span
              v-for="c in result.checks"
              :key="c.name"
              :class="c.ok ? 'text-toned' : 'text-bad'"
            >
              <UiIcon
                :name="c.ok ? 'check' : 'close'"
                :size="13"
              /> {{ c.name }}: {{ c.message }}
            </span>
            <a
              v-if="result.signInTestUrl"
              :href="result.signInTestUrl"
              target="_blank"
              rel="noopener"
              class="mt-1 text-accent underline"
            >{{ tt('Try a real sign-in (creates nothing, one use)') }}</a>
            <span
              v-else-if="result.ok"
              class="text-muted"
            >{{ tt('Save the provider to try a real sign-in.') }}</span>
          </div>

          <div class="flex flex-wrap items-center justify-end gap-2">
            <UiButton
              v-if="writable && form.id"
              size="md"
              tone="danger"
              :disabled="changing || testing"
              @click="change('delete')"
            >
              {{ confirming === form.id ? tt('Confirm delete') : tt('Delete') }}
            </UiButton>
            <span class="flex-1" />
            <UiButton
              size="md"
              variant="ghost"
              tone="muted"
              :disabled="changing || testing"
              @click="edit()"
            >
              {{ tt('Close') }}
            </UiButton>
            <template v-if="writable">
              <UiButton
                size="md"
                :disabled="changing || testing"
                @click="test"
              >
                {{ testing ? tt('Testing…') : tt('Test') }}
              </UiButton>
              <UiButton
                size="md"
                variant="primary"
                type="submit"
                :disabled="changing || testing"
              >
                {{ tt('Save') }}
              </UiButton>
            </template>
          </div>
        </form>
      </SettingsAddDialog>

      <h3 class="mt-4 mb-1 text-[13px] font-semibold text-strong">
        {{ tt('Require SSO') }}
      </h3>
      <p class="set-sub">
        {{ tt('Choose who can still sign in locally if your identity provider is unavailable.') }}
      </p>
      <UiSettingsToggle
        v-model="settings.requireSso"
        :label="tt('Only through an identity provider')"
        :description="tt('Local passwords and LDAP are refused, except for the logins below, which keep working when the provider is down.')"
        :toggle-label="tt('Require SSO')"
        :disabled="!writable"
      />
      <UiSettingsRow
        :label="tt('Break-glass logins')"
        :description="tt('Usernames or emails, one per line.')"
      >
        <UiTextarea
          v-model="settings.breakGlass"
          :aria-label="tt('Break-glass logins')"
          :disabled="!writable"
          spellcheck="false"
          size="sm"
          class="max-w-[280px]"
        />
      </UiSettingsRow>
      <div
        v-if="writable"
        class="mb-4 flex justify-end"
      >
        <UiButton
          size="md"
          :disabled="savingSettings"
          @click="saveSettings"
        >
          {{ tt('Save') }}
        </UiButton>
      </div>

      <h3 class="mt-4 mb-1 text-[13px] font-semibold text-strong">
        {{ tt('Two-factor sign-in') }}
      </h3>
      <p class="set-sub">
        {{ tt('People set up an authenticator in Settings, Account. Requiring it asks everyone covered to enroll at their next sign-in, and their connected devices stop working until they did. Turn it on for your own account first.') }}
      </p>
      <UiSettingsToggle
        :label="tt('Require a second factor')"
        :model-value="mfaPolicy.required"
        :disabled="!writable || savingMfa"
        @update:model-value="saveMfa({ required: $event })"
      />
      <UiSettingsRow
        :label="tt('For these roles')"
        :description="tt('None ticked: everyone.')"
      >
        <div class="flex gap-3 text-[12px] text-toned">
          <label
            v-for="r in roleIds"
            :key="r"
            class="flex items-center gap-1.5"
          >
            <input
              type="checkbox"
              :checked="mfaPolicy.roles.includes(r)"
              :disabled="!writable || savingMfa"
              @change="toggleMfaRole(r)"
            >{{ roles.label(r) }}
          </label>
        </div>
      </UiSettingsRow>
      <UiSettingsToggle
        :label="tt('Trust the identity provider')"
        :description="tt('People signing in through SSO are not asked again.')"
        :toggle-label="tt('Do not ask people signing in through SSO')"
        :model-value="mfaPolicy.exemptSso"
        :disabled="!writable || savingMfa"
        @update:model-value="saveMfa({ exemptSso: $event })"
      />
    </template>
  </UiSettingsSection>
</template>
