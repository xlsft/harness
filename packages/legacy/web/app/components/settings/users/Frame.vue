<script setup lang="ts">
import { formatAccountDate, formatDirectoryAge } from '~/lib/account/time'
import { USER_PASSWORD_MIN_LENGTH, useUserActions } from '~/composables/users/useUserActions'
import { useUserDirectory } from '~/composables/users/useUserDirectory'
import type { UserView } from '~/lib/users/types'

const directory = useUserDirectory()
const { users, query, loading, searchError, load, refresh } = directory
const {
  actions, error, form, saving, revealed, open, reset, confirming, busy,
  writable, permissions, roleOptions, roleHint
} = useUserActions(directory)

const SOURCE_LABEL: Record<UserView['source'], string> = { local: 'Local password', ldap: 'LDAP directory', sso: 'Identity provider', scim: 'Provisioned, signs in through SSO' }

function resolveDetails(user: UserView) {
  const details = [
    { label: tt('Created'), value: formatAccountDate(user.createdAt, 'en-US') },
    { label: tt('Last sign-in'), value: user.lastSignInAt ? formatAccountDate(user.lastSignInAt, 'en-US') : 'never' },
    { label: tt('Last seen'), value: formatDirectoryAge(user.lastSeenAt) },
    { label: tt('Sign-in'), value: SOURCE_LABEL[user.source] }
  ]
  if (user.groups.length) details.push({ label: tt('Groups'), value: user.groups.join(', ') })
  return details
}
</script>

<template>
  <UiSettingsSection
    :title="tt('Users')"
    :description="tt('Review accounts, roles and access to this server. {0}', [writable ? '' : tt('You have read-only access.')])"
  >
    <UiNotice
      v-if="error && !form"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <UiNotice
      v-if="searchError"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ searchError }}
      <template #actions>
        <UiButton
          size="md"
          @click="load"
        >
          {{ tt('Try again') }}
        </UiButton>
      </template>
    </UiNotice>

    <SettingsSecret
      v-if="revealed"
      role="status"
      class="mb-3"
      :value="revealed.password"
      :title="tt('New password for {0}', [revealed.email])"
      :description="tt('Shown only now. Hand it over securely; it cannot be shown again.')"
      @done="revealed = undefined"
    />

    <div class="mb-2 flex items-center gap-2">
      <UiInput
        v-model="query"
        type="search"
        :aria-label="tt('Search users')"
        :placeholder="tt('Search by name, username or email')"
        size="regular"
        class="min-w-0 flex-1 bg-default"
      />
      <SettingsAddButton
        v-if="writable"
        :label="tt('Add user')"
        @click="actions.add"
      />
    </div>

    <SettingsAddDialog
      v-if="form && writable"
      :title="tt('Add user')"
      :error="error"
      @close="form = undefined"
    >
      <form
        class="flex flex-col gap-4"
        :aria-label="tt('New user')"
        @submit.prevent="actions.create"
      >
        <SettingsUsersFields v-model="form" />
        <div class="flex justify-end gap-2">
          <UiButton
            size="md"
            variant="ghost"
            tone="muted"
            @click="form = undefined"
          >
            {{ tt('Cancel') }}
          </UiButton>
          <UiButton
            size="md"
            variant="primary"
            type="submit"
            :disabled="saving || (!!revealed && form.generatePassword && !form.ldap)"
          >
            {{ tt('Add') }}
          </UiButton>
        </div>
      </form>
    </SettingsAddDialog>

    <SettingsLoader
      v-if="loading"
      inline
    />
    <div
      v-else-if="users.length"
      class="set-list [&>*]:set-tile [&>*]:overflow-hidden"
    >
      <UiDisclosureRow
        v-for="u in users"
        :key="u.id"
        standalone
        :expanded="open === u.id"
        wrap
        @toggle="actions.toggle(u)"
      >
        <template #summary>
          <UiAvatar
            :src="u.image"
            :name="u.name"
            :seed="u.username || u.email || u.id"
            :size="28"
          />
          <span class="flex min-w-[220px] flex-1 flex-col gap-0.5">
            <span class="flex items-center gap-2 truncate text-strong">
              {{ u.name }}
              <span
                v-if="u.isSelf"
                class="text-[11px] text-muted"
              >{{ tt('you') }}</span>
              <span
                v-if="u.role !== 'user'"
                class="border border-default px-1 text-[10.5px] text-muted"
              >{{ u.role }}</span>
              <span
                v-if="u.source !== 'local'"
                class="border border-default px-1 text-[10.5px] text-muted"
              >{{ u.source.toUpperCase() }}</span>
              <span
                v-if="u.mfaEnabled"
                class="border border-default px-1 text-[10.5px] text-muted"
              >{{ tt('2FA') }}</span>
              <span
                v-if="u.disabled"
                class="border border-bad px-1 text-[10.5px] text-bad"
              >{{ tt('disabled') }}</span>
            </span>
            <span class="truncate text-[11.5px] text-muted">
              {{ [u.username ? `@${u.username}` : '', u.email].filter(Boolean).join(' · ') }}
            </span>
          </span>
          <span class="text-[11.5px] text-dimmed">{{ tt('signed in {0}', [formatDirectoryAge(u.lastSignInAt)]) }}</span>
        </template>
        <dl class="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[11.5px]">
          <template
            v-for="detail in resolveDetails(u)"
            :key="detail.label"
          >
            <dt class="text-muted">
              {{ detail.label }}
            </dt>
            <dd class="m-0 text-toned">
              {{ detail.value }}
            </dd>
          </template>
          <template v-if="u.disabled">
            <dt class="text-muted">
              {{ tt('Disabled') }}
            </dt><dd class="m-0 text-bad">
              {{ u.disabledReason || 'yes' }}
            </dd>
          </template>
        </dl>

        <div
          v-if="writable"
          class="flex flex-wrap items-center gap-1.5"
        >
          <UiSelect
            :disabled="busy"
            :model-value="u.role"
            :aria-label="tt('Role of {0}', [u.name])"
            :title="roleHint(u.role)"
            :options="roleOptions"
            class="mr-2 w-[140px]"
            @update:model-value="actions.setRole(u, $event)"
          />
          <UiButton
            v-for="action in actions.resolveActions(u)"
            :key="action.id"
            size="md"
            :tone="action.danger ? 'danger' : 'default'"
            :disabled="busy"
            @click="action.run"
          >
            {{ action.label }}
          </UiButton>
        </div>

        <SettingsUsersLimits
          v-if="permissions.quotas"
          :user-id="u.id"
          :name="u.name"
          :readonly="!permissions.editQuotas"
          @error="error = $event"
        />
        <div v-if="permissions.usage">
          <UiButton
            size="md"
            @click="actions.exportUsage(u)"
          >
            <UiIcon
              name="download"
              :size="11"
            />{{ tt('Usage as CSV') }}
          </UiButton>
        </div>

        <div
          v-if="u.source === 'local' && writable"
          class="flex flex-col gap-1.5"
        >
          <span class="text-[11.5px] text-muted">{{ tt('Password') }}</span>
          <form
            class="flex flex-wrap items-center gap-2"
            @submit.prevent="actions.resetPassword(u, false)"
          >
            <UiInput
              v-model="reset.password"
              size="regular"
              :disabled="busy"
              type="password"
              :minlength="USER_PASSWORD_MIN_LENGTH"
              autocomplete="new-password"
              :aria-label="tt('New password for {0}', [u.name])"
              :placeholder="tt('New password')"
              class="w-full bg-default max-w-[220px]"
            />
            <UiButton
              size="md"
              type="submit"
              :disabled="busy || reset.password.length < USER_PASSWORD_MIN_LENGTH"
            >
              {{ tt('Set') }}
            </UiButton>
            <UiButton
              size="md"
              :disabled="busy || saving || !!revealed"
              @click="actions.resetPassword(u, true)"
            >
              {{ tt('Generate new') }}
            </UiButton>
          </form>
        </div>
        <p
          v-else-if="u.source === 'ldap' || u.source === 'sso'"
          class="m-0 text-[11.5px] text-muted"
        >
          {{ tt('The password is managed in {0}.', [u.source === 'ldap' ? tt('the directory') : tt('the identity provider')]) }}
        </p>

        <SettingsUsersConnections
          v-if="permissions.sessions"
          :key="u.id"
          v-model:confirming="confirming"
          :user-id="u.id"
          :disabled="u.disabled"
          :writable="writable"
        />
      </UiDisclosureRow>
    </div>
    <p
      v-else-if="!searchError"
      class="m-0 border border-default px-3 py-5 text-center text-[12.5px] text-muted"
    >
      {{ query ? tt('No users match.') : tt('No users.') }}
    </p>

    <SettingsUsersGroups
      v-if="permissions.groups"
      :users="users"
      @changed="refresh"
    />
  </UiSettingsSection>
</template>
