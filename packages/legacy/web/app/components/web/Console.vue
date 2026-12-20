<script setup lang="ts">
import { resolveAvatar } from '~/lib/account/avatar'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { useWebConsole } from '~/composables/platform/useWebConsole'

const { state, sessionId, signOut, check } = useWebConsole()
const account = useAccountStore()
const name = computed(() => account.profile?.username || account.profile?.name || state.value.email?.split('@')[0] || '')
const avatar = computed(() => {
  const hash = account.profile?.imageObject?.sha256
  return hash ? '/api/objects/' + encodeURIComponent(hash) : resolveAvatar(account.profile)
})
watch(() => state.value.email, (email) => {
  if (email) void account.load()
})
const { submit, pending, error: signOutError } = useFormSubmission(signOut)
</script>

<template>
  <div class="flex h-svh min-h-0 flex-col bg-default">
    <UiLoader v-if="state.checking" />

    <div
      v-else-if="state.failed"
      role="alert"
      class="m-auto flex items-center gap-3 text-sm"
    >
      {{ tt('Could not check your session.') }}
      <UiButton
        size="md"
        @click="check"
      >
        {{ tt('Retry') }}
      </UiButton>
    </div>
    <Suspense v-else-if="state.email !== undefined">
      <WebWorkspace :session="sessionId">
        <UiMenu
          :label="tt('Account')"
          side="top"
          align="start"
        >
          <template #trigger>
            <button
              type="button"
              class="-ml-1.5 flex h-7 min-w-0 flex-1 items-center gap-2 px-1.5 text-left text-xs text-strong hover:bg-hover"
              :aria-label="tt('Account menu')"
              :title="state.email"
            >
              <UiAvatar
                :src="avatar"
                :name="name"
                :seed="account.profile?.username || state.email"
              />
              <span class="truncate">{{ name }}</span>
              <UiIcon
                name="down"
                :size="11"
              />
            </button>
          </template>
          <UiMenuItem
            :disabled="pending"
            @click="submit"
          >
            {{ signOutError ? tt('Retry') : tt('Sign out') }}
          </UiMenuItem>
        </UiMenu>
        <span
          v-if="signOutError"
          role="alert"
          class="text-xs text-bad"
        >{{ tt('Could not sign out') }} · {{ signOutError }}</span>
      </WebWorkspace>
      <template #fallback>
        <UiLoader />
      </template>
    </Suspense>
  </div>
</template>
