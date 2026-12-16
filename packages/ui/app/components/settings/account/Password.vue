<script setup lang="ts">
import { useFormSubmission } from '~/composables/forms/useFormSubmission'

const emit = defineEmits<{ changed: [] }>()
const account = useAccountStore()
const toast = useToast()
const scope = getCurrentScope()

const MIN_PASSWORD_LENGTH = 8
const fields = computed(() => [
  { key: 'current', label: tt('Current password') },
  { key: 'next', label: tt('New password') },
  { key: 'confirm', label: tt('Repeat new password') }
] as const)

const EMPTY_PASSWORD = { current: '', next: '', confirm: '', others: false }
const draft = ref<typeof EMPTY_PASSWORD>({ ...EMPTY_PASSWORD })
const mismatch = computed<boolean>(() => !!draft.value.confirm && draft.value.next !== draft.value.confirm)
const ready = computed<boolean>(() => !!draft.value.current && draft.value.next.length >= MIN_PASSWORD_LENGTH && draft.value.next === draft.value.confirm)

const { pending, error, submit } = useFormSubmission(async () => {
  if (!account.connected || !ready.value) return
  await account.changePassword(draft.value.current, draft.value.next, draft.value.others)
  if (!scope?.active) return
  draft.value = { ...EMPTY_PASSWORD }
  toast.add({ title: tt('Password changed'), color: 'neutral' })
  emit('changed')
})
</script>

<template>
  <UiSettingsSection
    class="mt-8"
    :title="tt('Password')"
    :description="tt('At least 8 characters.')"
  >
    <form
      class="set-row flex-col !items-stretch gap-2.5"
      @submit.prevent="submit"
    >
      <div class="grid grid-cols-3 gap-2 max-md:grid-cols-1">
        <UiInput
          v-for="field in fields"
          :key="field.key"
          v-model="draft[field.key]"
          type="password"
          :autocomplete="field.key === 'current' ? 'current-password' : 'new-password'"
          :placeholder="field.label"
          :aria-label="field.label"
          size="regular"
          class="w-full bg-default"
          :class="{ 'border-bad!': field.key === 'confirm' && mismatch }"
        />
      </div>
      <div class="flex items-center gap-3">
        <label class="flex flex-1 items-center gap-2 text-xs text-muted">
          <input
            v-model="draft.others"
            type="checkbox"
            class="accent-(--color-accent)"
          >{{ tt('Sign out everywhere else') }}
        </label>
        <UiNotice
          v-if="error || mismatch"
          variant="error"
          appearance="plain"
        >
          {{ mismatch ? tt('The passwords differ.') : error }}
        </UiNotice>
        <UiButton
          type="submit"
          variant="primary"
          size="md"
          :disabled="!ready || pending"
        >
          {{ tt('Change password') }}
        </UiButton>
      </div>
    </form>
  </UiSettingsSection>
</template>
