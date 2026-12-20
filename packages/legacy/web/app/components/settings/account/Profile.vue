<script setup lang="ts">
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { canRetry, useRecoveryStore } from '~/stores/recovery.store'
import { useAccountDevices } from '~/composables/account/useAccountDevices'
import { useAccountProfile } from '~/composables/account/useAccountProfile'
import { useAccountSession } from '~/composables/account/useAccountSession'
import { formatAccountActivity, formatAccountDate } from '~/lib/account/time'
import { User_Role, UserSource } from '~/gen/harness/auth/v1/auth_pb'
import { AVATAR_TYPES, resolveAvatar } from '~/lib/account/avatar'
import { availableLocales, chooseLocale, currentLocale } from '~~/modules/locales/runtime'
import { avatarColor } from '~~/modules/ui/utils/avatarColor'

const ROLE_NAME: Partial<Record<User_Role, string>> = { [User_Role.ADMIN]: tt('Admin'), [User_Role.AUDITOR]: tt('Auditor'), [User_Role.BILLING]: tt('Billing') }

const store = useSessionStore()
const accountLanguage = useAccountStore()
const toast = useToast()
const { desktop, host, signOut } = useAccountSession()
const recovery = useRecoveryStore()
const { pending: signingOut, error: signOutError, submit: leave } = useFormSubmission(async () => {
  const version = store.connectionVersion
  try {
    await signOut()
  } catch (cause) {
    if (!canRetry(cause)) throw cause
    await recovery.offer(cause, {
      title: tt('Could not sign out'),
      explanation: tt('Try signing out of {0} again? This stops the local agent and forgets its credentials.', [host.value]),
      current: () => store.connectionVersion === version,
      perform: signOut
    })
  }
})
const { profile, error, draft, busy, canRename, editName, saveName, changeAvatar } = useAccountProfile()
const { devices, devicesError, loadDevices, revoke, revoking, confirming } = useAccountDevices()
const picker = ref<HTMLInputElement | null>(null)

const SIGN_IN = {
  [UserSource.LOCAL]: { label: tt('Password'), description: tt('A password stored on this server.') },
  [UserSource.LDAP]: { label: 'LDAP', description: tt('The directory (LDAP) manages your name and password.') },
  [UserSource.SSO]: { label: 'SSO', description: tt('Your identity provider manages your name and password.') },
  [UserSource.SCIM]: { label: 'SSO', description: tt('Provisioned by your organization. You sign in through SSO.') },
  [UserSource.UNSPECIFIED]: undefined
}

const methods = {
  async pickLocale(value: string) {
    if (value === currentLocale()) return
    if (chooseLocale(value)) {
      try {
        await accountLanguage.setLanguage(value)
      } catch {
        toast.add({ title: tt('Language saved locally. Chat apps could not sync.'), color: 'error' })
        return
      }
      return window.location.reload()
    }
    toast.add({ title: tt('Could not save the language on this device.'), color: 'error' })
  },
  pickAvatar(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (file) return changeAvatar(file)
  }
}

const displayName = computed<string>(() => profile.value?.name || profile.value?.username || store.userEmail)
const ldap = computed<boolean>(() => profile.value?.source === UserSource.LDAP)
const signIn = computed<typeof SIGN_IN[UserSource.LOCAL]>(() => SIGN_IN[profile.value?.source ?? UserSource.LOCAL] ?? SIGN_IN[UserSource.LOCAL])
</script>

<template>
  <h2 class="set-h">
    {{ tt('Account') }}
  </h2>
  <p class="set-sub">
    {{ tt('Manage your profile, sign-in methods and devices on {0}.', [host || tt('this server')]) }}
  </p>
  <p
    v-if="error"
    class="m-0 mb-3 border border-bad px-3 py-2 text-[12px] text-bad select-text"
  >
    {{ error }}
  </p>

  <div class="set-row !items-center !justify-start gap-4 mb-2">
    <button
      type="button"
      class="group relative size-14 shrink-0 overflow-hidden rounded-box border border-line outline-none focus-visible:border-accent"
      :aria-label="profile?.image ? tt('Change picture') : tt('Add a picture')"
      :disabled="busy"
      @click="picker?.click()"
    >
      <img
        v-if="profile?.image"
        :src="resolveAvatar(profile)"
        alt=""
        class="size-full object-cover"
      >
      <span
        v-else
        class="flex size-full items-center justify-center text-[24px] font-bold text-white"
        :style="{ background: avatarColor(profile?.username || profile?.name || store.userEmail || '') }"
      >{{ (displayName || '?').charAt(0).toUpperCase() }}</span>
      <span class="absolute inset-0 hidden items-center justify-center bg-ground/60 text-strong group-hover:flex">
        <UiIcon
          :name="busy ? 'loading' : 'upload'"
          :spin="busy"
        />
      </span>
    </button>
    <input
      ref="picker"
      type="file"
      :accept="AVATAR_TYPES.join(',')"
      class="hidden"
      @change="methods.pickAvatar"
    >
    <div class="flex min-w-0 flex-1 flex-col gap-1">
      <div
        v-if="draft && canRename"
        class="flex items-center gap-2"
      >
        <UiInput
          v-model="draft.name"
          :aria-label="tt('Display name')"
          autocapitalize="off"
          autocorrect="off"
          spellcheck="false"
          size="regular"
          class="w-full bg-default max-w-[280px]"
          maxlength="80"
          @keydown.enter="saveName"
          @keydown.esc.stop="draft = undefined"
        />
        <UiButton
          variant="primary"
          size="md"
          :disabled="busy"
          @click="saveName"
        >
          {{ tt('Save') }}
        </UiButton>
        <UiButton
          size="md"
          tone="muted"
          @click="draft = undefined"
        >
          {{ tt('Cancel') }}
        </UiButton>
      </div>
      <div
        v-else
        class="flex items-center gap-2"
      >
        <span class="truncate text-[15px] font-semibold text-strong">{{ displayName }}</span>
        <button
          v-if="canRename"
          type="button"
          :aria-label="tt('Edit name')"
          class="text-muted hover:text-strong"
          @click="editName"
        >
          <UiIcon
            name="edit"
            :size="13"
          />
        </button>
      </div>
      <span class="truncate text-[12px] text-muted">
        <template v-if="profile?.username">@{{ profile.username }} · </template><span class="select-all">{{ profile?.email || store.userEmail }}</span>
      </span>
      <span class="flex flex-wrap gap-1.5 text-[11px]">
        <span
          v-if="profile"
          class="border px-1.5"
          :class="profile.role === User_Role.ADMIN ? 'border-accent text-accent' : 'border-line text-muted'"
        >{{ ROLE_NAME[profile.role] ?? tt('Member') }}</span>
        <span
          v-if="ldap"
          class="border border-line px-1.5 text-muted"
        >{{ tt('Directory account') }}</span>
        <UiGroupChip
          v-for="g in profile?.groups ?? []"
          :key="g"
          :name="g"
        />
      </span>
    </div>
    <UiButton
      v-if="profile?.image"
      size="md"
      tone="muted"
      :disabled="busy"
      @click="changeAvatar()"
    >
      {{ tt('Remove picture') }}
    </UiButton>
  </div>
  <UiSettingsSelect
    v-if="desktop"
    :label="tt('Language')"
    :description="tt('Changing the language reloads the app on this device.')"
    :model-value="currentLocale()"
    :options="availableLocales()"
    @update:model-value="methods.pickLocale"
  />
  <UiSettingsRow
    :label="tt('Default reaction')"
    :description="tt('Double-click an answer to send this reaction.')"
  >
    <AccountReaction variant="settings" />
  </UiSettingsRow>
  <UiSettingsRow
    :label="tt('Signs in with')"
    :description="signIn.description"
  >
    <span class="text-[12.5px] text-strong">{{ signIn.label }}</span>
  </UiSettingsRow>
  <UiSettingsRow
    :label="tt('Member since')"
  >
    <span class="text-[12.5px] text-strong">{{ formatAccountDate(profile?.createdAt ?? '') }}</span>
  </UiSettingsRow>
  <UiSettingsRow
    :label="tt('Last sign-in')"
  >
    <span class="text-[12.5px] text-strong">{{ formatAccountActivity(profile?.lastSignInAt ?? '', 'profile') }}</span>
  </UiSettingsRow>

  <SettingsAccountMfa v-if="profile" />

  <SettingsAccountPassword
    v-if="profile && (profile.source === UserSource.LOCAL || !SIGN_IN[profile.source])"
    :key="profile.id"
    @changed="loadDevices"
  />

  <h2 class="set-h mt-8">
    {{ tt('Devices') }}
  </h2>
  <p class="set-sub">
    {{ tt('Computers signed in to your account. Signing one out stops its agent from reaching the server.') }}
  </p>
  <p
    v-if="devicesError"
    class="m-0 mb-3 border border-bad px-3 py-2 text-[12px] text-bad select-text"
  >
    {{ devicesError }}
  </p>
  <div
    v-for="d in devices"
    :key="d.id"
    class="set-row !items-center"
  >
    <UiIcon
      name="monitor"
      class="mt-px shrink-0 text-muted"
    />
    <div class="set-label min-w-0 flex-1">
      <span class="flex items-center gap-2">
        <span class="truncate">{{ d.name || tt('Unnamed device') }}</span>
        <span
          v-if="d.current"
          class="border border-accent px-1.5 text-[11px] text-accent"
        >{{ tt('this device') }}</span>
      </span>
      <span class="set-desc">{{ tt('{0} · signed in {1} · seen {2}', [[d.os && `${d.os}/${d.arch}`, d.clientName].filter(Boolean).join(' · ') || tt('Unknown client'), formatAccountDate(d.createdAt), formatAccountActivity(d.lastSeenAt, 'profile')]) }}</span>
    </div>
    <UiButton
      v-if="!d.current"
      size="md"
      tone="danger"
      :disabled="revoking.has(d.id)"
      @click="revoke(d)"
      @blur="confirming = ''"
    >
      {{ confirming === d.id ? tt('Sign out?') : tt('Sign out') }}
    </UiButton>
  </div>

  <UiSettingsRow
    v-if="desktop"
    class="mt-8"
    :label="tt('Sign out of this computer')"
    :description="tt('Stops the agent here and forgets its credentials.')"
  >
    <UiButton
      size="md"
      tone="danger"
      :disabled="signingOut"
      @click="leave"
    >
      {{ tt('Sign out') }}
    </UiButton>
  </UiSettingsRow>
  <p
    v-if="signOutError"
    role="alert"
    class="text-xs text-bad"
  >
    {{ tt('Could not sign out') }} · {{ signOutError }}
  </p>
</template>
