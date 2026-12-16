<script setup lang="ts">
import { useSsoProviderForm } from '~/composables/settings/useSsoProviderForm'
import { useIdentitySettings } from '~/composables/settings/useIdentitySettings'
import { lines, emptySsoProvider, type MfaPolicy, type SsoProviderView, type SsoSettings } from '~/lib/enterprise/types'
import type { UserRole } from '~/lib/users/types'

const enterpriseStore = useEnterpriseStore()

const providers = ref<SsoProviderView[]>([])
const settings = ref({ requireSso: false, breakGlass: '' })
let accepted = { ...settings.value }
const mfaPolicy = ref<MfaPolicy>({ required: false, roles: [], exemptSso: false })
const { roles, writable, loading, error, run, useSubmission } = useIdentitySettings(() => load('initial'))
const { form, result, confirming, edit, change, changing, test, testing } = useSsoProviderForm(useSubmission, () => load('providers'))
const PROTOCOLS = [
  { id: 'oidc', label: tt('Add OIDC provider') },
  { id: 'saml', label: tt('Add SAML provider') }
] as const
const ROLES = computed(() => roles.roles.value.map(r => r.id))

function matchesSettings(snapshot: typeof accepted) {
  return settings.value.requireSso === snapshot.requireSso && settings.value.breakGlass === snapshot.breakGlass
}

function showSettings(value: SsoSettings, before = accepted) {
  accepted = { requireSso: value.requireSso, breakGlass: value.breakGlassLogins.join('\n') }
  if (matchesSettings(before)) settings.value = { ...accepted }
}

async function load(scope: 'initial' | 'providers') {
  // Requiring SSO depends on enabled providers. Recheck only a clean policy.
  const before = accepted
  const [list, requirements, mfa] = await Promise.all([
    enterpriseStore.listSso(),
    !savingSettings.value && matchesSettings(before) ? enterpriseStore.getSsoSettings() : undefined,
    scope === 'initial' ? enterpriseStore.getMfaPolicy() : undefined
  ])
  providers.value = list
  if (requirements && before === accepted && !savingSettings.value) showSettings(requirements)
  if (mfa) mfaPolicy.value = mfa
}

const { submit: saveSettings, pending: savingSettings } = useSubmission(async () => {
  const draft = { ...settings.value }
  const saved = await enterpriseStore.setSsoSettings({ requireSso: draft.requireSso, breakGlassLogins: lines(draft.breakGlass) })
  showSettings(saved, draft)
  if (matchesSettings(accepted)) showSettings(await enterpriseStore.getSsoSettings())
})

async function saveMfa(patch: Partial<MfaPolicy>) {
  const before = mfaPolicy.value
  mfaPolicy.value = { ...before, ...patch }
  const ok = await run(async () => {
    mfaPolicy.value = await enterpriseStore.setMfaPolicy(mfaPolicy.value)
  })
  if (!ok) mfaPolicy.value = before
}

function toggleMfaRole(r: UserRole) {
  const roles = mfaPolicy.value.roles.includes(r) ? mfaPolicy.value.roles.filter(x => x !== r) : [...mfaPolicy.value.roles, r]
  saveMfa({ roles })
}
</script>

<template>
  <UiSettingsSection
    :title="tt('Single sign-on')"
    :description="tt('Sign-in through your identity provider, over OIDC or SAML. Enabled providers show on the sign-in page, which the desktop app and the CLI open to connect, so no client needs setting up. Accounts are created at first sign-in, or provisioned first through Provisioning.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <p
      v-if="loading"
      class="m-0 py-4 text-[12.5px] text-muted"
    >
      {{ tt('Loading…') }}
    </p>
    <template v-else>
      <div
        v-if="providers.length"
        class="mb-2 overflow-hidden border border-default"
      >
        <button
          v-for="p in providers"
          :key="p.id"
          type="button"
          class="flex w-full items-center gap-2 rounded-none border-b border-default px-3 py-2.5 text-left text-[12.5px] last:border-b-0 hover:bg-hover"
          @click="edit(p)"
        >
          <span class="min-w-0 flex-1 truncate text-strong">{{ p.name }}</span>
          <span class="border border-default px-1 text-[10.5px] text-muted">{{ p.protocol.toUpperCase() }}</span>
          <span
            class="text-[11.5px]"
            :class="p.enabled ? 'text-ok' : 'text-muted'"
          >{{ p.enabled ? 'enabled' : 'off' }}</span>
        </button>
      </div>
      <div
        v-if="writable && !form"
        class="mb-4 flex gap-2"
      >
        <UiButton
          v-for="protocol in PROTOCOLS"
          :key="protocol.id"
          size="sm"
          @click="edit(emptySsoProvider(protocol.id))"
        >
          <UiIcon
            name="plus"
            :size="12"
          />{{ protocol.label }}
        </UiButton>
      </div>

      <form
        v-if="form"
        class="mb-4 flex flex-col gap-3 border border-default p-3"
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
          >{{ c.ok ? '✓' : '✗' }} {{ c.name }}: {{ c.message }}</span>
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
            :disabled="changing"
            @click="change('delete')"
          >
            {{ confirming === form.id ? tt('Confirm delete') : tt('Delete') }}
          </UiButton>
          <span class="flex-1" />
          <UiButton
            size="md"
            variant="ghost"
            tone="muted"
            @click="edit()"
          >
            {{ tt('Close') }}
          </UiButton>
          <template v-if="writable">
            <UiButton
              size="md"
              :disabled="testing"
              @click="test"
            >
              {{ testing ? tt('Testing…') : tt('Test') }}
            </UiButton>
            <UiButton
              size="md"
              variant="primary"
              type="submit"
              :disabled="changing"
            >
              {{ tt('Save') }}
            </UiButton>
          </template>
        </div>
      </form>

      <h3 class="mt-4 mb-1 text-[12.5px] font-semibold text-strong">
        {{ tt('Require SSO') }}
      </h3>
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
          size="sm"
          :disabled="savingSettings"
          @click="saveSettings"
        >
          {{ tt('Save') }}
        </UiButton>
      </div>

      <h3 class="mt-4 mb-1 text-[12.5px] font-semibold text-strong">
        {{ tt('Two-factor sign-in') }}
      </h3>
      <p class="set-sub">
        {{ tt('People set up an authenticator in Settings, Account. Requiring it asks everyone covered to enroll at their next sign-in, and their connected devices stop working until they did. Turn it on for your own account first.') }}
      </p>
      <UiSettingsToggle
        :label="tt('Require a second factor')"
        :model-value="mfaPolicy.required"
        :disabled="!writable"
        @update:model-value="saveMfa({ required: $event })"
      />
      <UiSettingsRow
        :label="tt('For these roles')"
        :description="tt('None ticked: everyone.')"
      >
        <div class="flex gap-3 text-[12px] text-toned">
          <label
            v-for="r in ROLES"
            :key="r"
            class="flex items-center gap-1.5"
          >
            <input
              type="checkbox"
              :checked="mfaPolicy.roles.includes(r)"
              :disabled="!writable"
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
        :disabled="!writable"
        @update:model-value="saveMfa({ exemptSso: $event })"
      />
    </template>
  </UiSettingsSection>
</template>
