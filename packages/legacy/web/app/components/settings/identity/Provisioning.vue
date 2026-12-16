<script setup lang="ts">
import { useCopyText } from '~/composables/platform/useCopyText'
import { useScimForm } from '~/composables/settings/useScimForm'

const adding = ref(false)
const copyText = useCopyText()
const {
  state, mappings, dirty, name, revealed, writable, error, confirming,
  create, creating, revoke, saveMappings, saving
} = useScimForm()

async function createToken() {
  await create()
  if (revealed.value && !name.value) adding.value = false
}

const when = (iso: string) => iso ? new Date(iso).toLocaleString() : 'never'
</script>

<template>
  <UiSettingsSection
    :title="tt('User sync (SCIM)')"
    :description="tt('Keep accounts and groups in sync with your identity provider. Deactivating someone there signs them out here. Synced users sign in with SSO.')"
  >
    <UiNotice
      v-if="error && !adding"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <template v-if="state">
      <div class="set-tile mb-6 flex items-center gap-3 p-4">
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <span class="text-[13px] font-medium text-strong">{{ tt('SCIM base URL') }}</span>
          <code class="wrap-anywhere text-xs text-muted select-all">{{ state.baseUrl }}</code>
        </div>
        <UiButton
          size="md"
          @click="copyText(state.baseUrl)"
        >
          {{ tt('Copy') }}
        </UiButton>
      </div>

      <SettingsSecret
        v-if="revealed"
        role="status"
        class="mb-3"
        :value="revealed.value"
        :title="tt('Token {0}', [revealed.name])"
        :description="tt('Shown only now. Paste it into your identity provider; it cannot be shown again.')"
        @done="revealed = undefined"
      />

      <div class="flex items-center justify-between gap-3">
        <h3 class="m-0 text-[13px] font-semibold text-strong">
          {{ tt('Tokens') }}
        </h3>
        <SettingsAddButton
          v-if="writable"
          :label="tt('Add token')"
          :disabled="!!revealed"
          @click="adding = true"
        />
      </div>
      <p class="set-sub">
        {{ tt('Give your identity provider a token to sync accounts and groups.') }}
      </p>
      <div
        v-if="state.tokens.length"
        class="mb-2 set-list [&>*]:set-tile [&>*]:overflow-hidden"
      >
        <div
          v-for="t in state.tokens"
          :key="t.id"
          class="flex items-center gap-3 px-4 py-3 text-[13px]"
        >
          <span class="min-w-0 flex-1 truncate text-strong">{{ t.name }}</span>
          <span class="text-[11.5px] text-dimmed">{{ tt('last used {0}', [when(t.lastUsedAt)]) }}</span>
          <UiButton
            v-if="writable"
            size="md"
            tone="danger"
            @click="revoke(t.id)"
          >
            {{ confirming === t.id ? tt('Confirm revoke') : tt('Revoke') }}
          </UiButton>
        </div>
      </div>
      <p
        v-else
        class="set-tile m-0 p-5 text-center text-xs text-muted"
      >
        {{ tt('No tokens yet.') }}
      </p>
      <SettingsAddDialog
        v-if="writable && adding"
        :title="tt('Add token')"
        :error="error"
        @close="adding = false"
      >
        <form
          class="flex flex-col gap-4"
          @submit.prevent="createToken"
        >
          <UiField
            v-model="name"
            :label="tt('Token name')"
            :placeholder="tt('For example, Okta')"
          />
          <p class="set-desc">
            {{ tt('Copy the token after creating it. You’ll only see it once.') }}
          </p>
          <UiButton
            size="md"
            type="submit"
            variant="primary"
            class="self-end"
            :disabled="creating || !name.trim()"
          >
            {{ tt('Create token') }}
          </UiButton>
        </form>
      </SettingsAddDialog>

      <div class="mt-6 flex items-center justify-between gap-3">
        <h3 class="m-0 text-[13px] font-semibold text-strong">
          {{ tt('Group to role rules') }}
        </h3>
        <SettingsAddButton
          v-if="writable"
          :label="tt('Add rule')"
          @click="mappings = [...mappings, { group: '', role: 'user' }]"
        />
      </div>
      <p class="set-sub">
        {{ tt('The first matching group sets the role. Unmatched members get the User role. Without rules, assign roles in Users.') }}
      </p>
      <p
        v-if="!mappings.length"
        class="set-tile m-0 p-5 text-center text-xs text-muted"
      >
        {{ tt('No rules yet.') }}
      </p>
      <SettingsIdentityMappings
        v-else
        v-model="mappings"
        hide-add
        :readonly="!writable"
        :placeholder="tt('SCIM group display name')"
      />
      <div
        v-if="writable && dirty"
        class="mt-3 flex justify-end"
      >
        <UiButton
          size="md"
          :disabled="saving"
          @click="saveMappings"
        >
          {{ tt('Save rules') }}
        </UiButton>
      </div>
    </template>
    <SettingsLoader v-else-if="!error" />
  </UiSettingsSection>
</template>
