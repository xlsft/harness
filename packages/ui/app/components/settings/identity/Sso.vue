<script setup lang="ts">
import { errorText } from '~/lib/error'

// Settings > SSO: OIDC and SAML identity providers, next to LDAP. Enabled ones become buttons on the sign-in page, the page the
// desktop app and the CLI open to connect, so no client needs anything else. A Test runs on the form before it is saved, and a
// saved provider offers a real sign-in that shows what came back and creates nothing. The client secret is write-only. Below,
// the requirement to sign in through SSO, and the requirement of a second factor.
import { emptySsoProvider, type MfaPolicy, type SsoProtocol, type SsoProviderView, type SsoSettings, type SsoTestResult } from '~/lib/enterprise/types'
import type { UserRole } from '~/lib/users/types'
import { lines } from '~/lib/enterprise/types'

const enterpriseStore = useEnterpriseStore()
const access = useAccess()
const writable = computed(() => access.can('sign_in.write'))

const providers = ref<SsoProviderView[]>([])
const settings = ref<SsoSettings>({ requireSso: false, breakGlassLogins: [] })
const breakGlass = ref('')
const mfaPolicy = ref<MfaPolicy>({ required: false, roles: [], exemptSso: false })
const form = ref<SsoProviderView>(emptySsoProvider())
const editing = ref<boolean>(false)
const scopes = ref('')
const domains = ref('')
const allowedGroups = ref('')
const result = ref<SsoTestResult | null>(null)
const testing = ref(false)
const saving = ref(false)
const error = ref('')
const confirming = ref('')
const loading = ref(true)

async function run(fn: () => Promise<unknown>) {
  try {
    await fn()
    error.value = ''
    return true
  } catch (e) {
    error.value = errorText(e)
    return false
  }
}

async function load() {
  await run(async () => {
    const [p, s, m] = await Promise.all([enterpriseStore.listSso(), enterpriseStore.getSsoSettings(), enterpriseStore.getMfaPolicy()])
    providers.value = p
    settings.value = s
    breakGlass.value = s.breakGlassLogins.join('\n')
    mfaPolicy.value = m
  })
  loading.value = false
}
onMounted(load)

function edit(p: SsoProviderView) {
  editing.value = true
  form.value = { ...p, clientSecret: '', clearClientSecret: false, roleMappings: [...p.roleMappings] }
  scopes.value = p.scopes.join(' ')
  domains.value = p.allowedDomains.join('\n')
  allowedGroups.value = p.allowedGroups.join('\n')
  result.value = null
}

function closeEditor() {
  editing.value = false
  form.value = emptySsoProvider()
}

function add(protocol: SsoProtocol) {
  edit(emptySsoProvider(protocol))
}

function current(): SsoProviderView {
  const f = form.value
  return { ...f, scopes: scopes.value.split(/\s+/).filter(Boolean), allowedDomains: lines(domains.value), allowedGroups: lines(allowedGroups.value) }
}

async function save() {
  saving.value = true
  const ok = await run(async () => {
    const saved = await enterpriseStore.saveSso(current())
    // Stays open: now it has the URLs to register at the provider, and can be tried.
    edit(saved)
  })
  saving.value = false
  if (ok) await load()
}

async function test() {
  testing.value = true
  result.value = null
  await run(async () => {
    result.value = await enterpriseStore.testSso(current())
  })
  testing.value = false
}

async function remove(p: SsoProviderView) {
  if (confirming.value !== p.id) {
    confirming.value = p.id
    return
  }
  confirming.value = ''
  if (await run(() => enterpriseStore.deleteSso(p.id))) {
    closeEditor()
    await load()
  }
}

async function saveSettings() {
  await run(async () => {
    settings.value = await enterpriseStore.setSsoSettings({ requireSso: settings.value.requireSso, breakGlassLogins: lines(breakGlass.value) })
    breakGlass.value = settings.value.breakGlassLogins.join('\n')
  })
  await load()
}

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

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    // Select and copy by hand.
  }
}

const area = 'min-h-[64px] w-full resize-y border border-accented bg-default px-2 py-1.5 font-mono text-[12px] text-strong outline-none focus:border-accent disabled:opacity-60'
const label = 'flex flex-col gap-1 text-[11.5px] text-muted'
const roles = useRoles()
const ROLES = computed(() => roles.roles.value.map(r => r.id))
onMounted(() => roles.load())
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
        v-if="writable && !editing"
        class="mb-4 flex gap-2"
      >
        <UiButton
          size="sm"
          @click="add('oidc')"
        >
          <UiIcon
            name="plus"
            :size="12"
          />{{ tt('Add OIDC provider') }}
        </UiButton>
        <UiButton
          size="sm"
          @click="add('saml')"
        >
          <UiIcon
            name="plus"
            :size="12"
          />{{ tt('Add SAML provider') }}
        </UiButton>
      </div>

      <form
        v-if="editing"
        class="mb-4 flex flex-col gap-3 border border-default p-3"
        :aria-label="`${form.protocol.toUpperCase()} provider`"
        @submit.prevent="save"
      >
        <div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
          <label :class="label">{{ tt('Name on the sign-in button') }}
            <UiInput
              v-model="form.name"
              required
              :disabled="!writable"
              :placeholder="tt('Corp SSO')"
              size="regular"
              class="w-full bg-default"
            />
          </label>
          <label class="flex items-center gap-2 self-end text-[12px] text-toned">
            <UiToggle
              v-model="form.enabled"
              :disabled="!writable"
              :label="tt('Enabled')"
            />{{ tt('Enabled') }}
          </label>
        </div>

        <template v-if="form.protocol === 'oidc'">
          <label :class="label">{{ tt('Issuer URL') }}
            <UiInput
              v-model="form.issuer"
              :disabled="!writable"
              placeholder="https://idp.example.com/realms/corp"
              spellcheck="false"
              size="regular"
              class="w-full bg-default"
            />
          </label>
          <div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
            <label :class="label">{{ tt('Client ID') }}
              <UiInput
                v-model="form.clientId"
                :disabled="!writable"
                spellcheck="false"
                autocomplete="off"
                size="regular"
                class="w-full bg-default"
              />
            </label>
            <label :class="label">{{ tt('Client secret{0}', [form.clientSecretSet ? ' (set; empty keeps it)' : '']) }}
              <UiInput
                v-model="form.clientSecret"
                type="password"
                :disabled="!writable"
                autocomplete="new-password"
                :placeholder="form.clientSecretSet ? '••••••••' : tt('Empty for a public client')"
                size="regular"
                class="w-full bg-default"
              />
            </label>
          </div>
          <label :class="label">{{ tt('Extra scopes, besides openid, email and profile') }}
            <UiInput
              v-model="scopes"
              :disabled="!writable"
              placeholder="groups"
              spellcheck="false"
              size="regular"
              class="w-full bg-default"
            />
          </label>
          <div
            v-if="form.redirectUri"
            class="flex items-center gap-2 text-[11.5px] text-muted"
          >
            <span>{{ tt('Redirect URI to register') }}</span>
            <code class="min-w-0 flex-1 truncate border border-default bg-raised px-2 py-1 text-[11.5px] text-strong select-all">{{ form.redirectUri }}</code>
            <UiButton
              size="xs"
              @click="copy(form.redirectUri)"
            >
              {{ tt('Copy') }}
            </UiButton>
          </div>
        </template>

        <template v-else>
          <label :class="label">{{ tt('Identity provider\'s sign-in URL') }}
            <UiInput
              v-model="form.idpSsoUrl"
              :disabled="!writable"
              placeholder="https://idp.example.com/sso/saml"
              spellcheck="false"
              size="regular"
              class="w-full bg-default"
            />
          </label>
          <label :class="label">{{ tt('Identity provider\'s entity ID') }}
            <UiInput
              v-model="form.idpEntityId"
              :disabled="!writable"
              placeholder="https://idp.example.com/entity"
              spellcheck="false"
              size="regular"
              class="w-full bg-default"
            />
          </label>
          <label :class="label">{{ tt('Identity provider\'s signing certificate (PEM)') }}
            <textarea
              v-model="form.idpCertificate"
              :disabled="!writable"
              placeholder="-----BEGIN CERTIFICATE-----"
              spellcheck="false"
              :class="area"
            />
          </label>
          <dl
            v-if="form.samlAcsUrl"
            class="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11.5px]"
          >
            <dt class="text-muted">
              {{ tt('ACS URL') }}
            </dt><dd class="m-0 truncate text-toned select-all">
              {{ form.samlAcsUrl }}
            </dd>
            <dt class="text-muted">
              {{ tt('Entity ID') }}
            </dt><dd class="m-0 truncate text-toned select-all">
              {{ form.samlEntityId }}
            </dd>
            <dt class="text-muted">
              {{ tt('Metadata') }}
            </dt><dd class="m-0 truncate text-toned select-all">
              {{ form.samlMetadataUrl }}
            </dd>
          </dl>
        </template>

        <details class="text-[12px] text-toned">
          <summary class="cursor-pointer text-[12px] text-muted">
            {{ tt('Attribute names, who may sign in') }}
          </summary>
          <div class="mt-3 flex flex-col gap-3">
            <div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <label :class="label">{{ tt('Email attribute') }}
                <UiInput
                  v-model="form.emailAttribute"
                  :disabled="!writable"
                  placeholder="email"
                  spellcheck="false"
                  size="regular"
                  class="w-full bg-default"
                />
              </label>
              <label :class="label">{{ tt('Name attribute') }}
                <UiInput
                  v-model="form.nameAttribute"
                  :disabled="!writable"
                  :placeholder="form.protocol === 'oidc' ? 'name' : 'displayName'"
                  spellcheck="false"
                  size="regular"
                  class="w-full bg-default"
                />
              </label>
              <label :class="label">{{ tt('Username attribute') }}
                <UiInput
                  v-model="form.usernameAttribute"
                  :disabled="!writable"
                  :placeholder="form.protocol === 'oidc' ? 'preferred_username' : 'username'"
                  spellcheck="false"
                  size="regular"
                  class="w-full bg-default"
                />
              </label>
              <label :class="label">{{ tt('Groups attribute') }}
                <UiInput
                  v-model="form.groupsAttribute"
                  :disabled="!writable"
                  placeholder="groups"
                  spellcheck="false"
                  size="regular"
                  class="w-full bg-default"
                />
              </label>
            </div>
            <div class="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
              <label :class="label">{{ tt('Allowed email domains, one per line') }}
                <textarea
                  v-model="domains"
                  :disabled="!writable"
                  placeholder="corp.example.com"
                  spellcheck="false"
                  :class="area"
                />
              </label>
              <label :class="label">{{ tt('Allowed groups, one per line') }}
                <textarea
                  v-model="allowedGroups"
                  :disabled="!writable"
                  spellcheck="false"
                  :class="area"
                />
              </label>
            </div>
            <label class="flex items-center gap-2 text-[12px] text-toned">
              <UiToggle
                v-model="form.autoCreateUsers"
                :disabled="!writable"
                :label="tt('Create accounts at first sign-in')"
              />{{ tt('Create accounts at first sign-in') }}
            </label>
          </div>
        </details>

        <div class="flex flex-col gap-1.5">
          <span class="text-[11.5px] text-muted">{{ tt('Group to role rules, re-checked at every sign-in. First match wins; no match is a plain user. No rules: roles are managed in Users.') }}</span>
          <SettingsIdentityMappings
            v-model="form.roleMappings"
            :readonly="!writable"
            :placeholder="tt('Group name from the provider')"
          />
        </div>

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
            @click="remove(form)"
          >
            {{ confirming === form.id ? tt('Confirm delete') : tt('Delete') }}
          </UiButton>
          <span class="flex-1" />
          <UiButton
            size="md"
            variant="ghost"
            tone="muted"
            @click="closeEditor"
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
              :disabled="saving"
            >
              {{ tt('Save') }}
            </UiButton>
          </template>
        </div>
      </form>

      <h3 class="mt-4 mb-1 text-[12.5px] font-semibold text-strong">
        {{ tt('Require SSO') }}
      </h3>
      <UiSettingsRow
        :label="tt('Only through an identity provider')"
        :description="tt('Local passwords and LDAP are refused, except for the logins below, which keep working when the provider is down.')"
      >
        <UiToggle
          v-model="settings.requireSso"
          :disabled="!writable"
          :label="tt('Require SSO')"
        />
      </UiSettingsRow>
      <UiSettingsRow
        :label="tt('Break-glass logins')"
        :description="tt('Usernames or emails, one per line.')"
      >
        <textarea
          v-model="breakGlass"
          :aria-label="tt('Break-glass logins')"
          :disabled="!writable"
          spellcheck="false"
          :class="area"
          class="max-w-[280px]"
        />
      </UiSettingsRow>
      <div
        v-if="writable"
        class="mb-4 flex justify-end"
      >
        <UiButton
          size="sm"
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
      <UiSettingsRow
        :label="tt('Require a second factor')"
      >
        <UiToggle
          :model-value="mfaPolicy.required"
          :disabled="!writable"
          :label="tt('Require a second factor')"
          @update:model-value="saveMfa({ required: $event })"
        />
      </UiSettingsRow>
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
      <UiSettingsRow
        :label="tt('Trust the identity provider')"
        :description="tt('People signing in through SSO are not asked again.')"
      >
        <UiToggle
          :model-value="mfaPolicy.exemptSso"
          :disabled="!writable"
          :label="tt('Do not ask people signing in through SSO')"
          @update:model-value="saveMfa({ exemptSso: $event })"
        />
      </UiSettingsRow>
    </template>
  </UiSettingsSection>
</template>
