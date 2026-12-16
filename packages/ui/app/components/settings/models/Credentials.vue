<script setup lang="ts">
import type { PresetView, ProviderCredentialView, ProviderView } from '~/lib/providers/types'

type KeyTarget = { kind: 'primary' } | { kind: 'add' } | { kind: 'replace', id: string }
type KeyDraft = KeyTarget & { providerId: string, apiKey: string, label: string, pending?: boolean }

const props = defineProps<{
  provider: ProviderView
  preset?: PresetView
  commit: (request: () => Promise<ProviderView>, target: 'primary' | 'credential') => Promise<boolean>
}>()

const store = useProvidersStore()
const keyForm = ref<KeyDraft>()
const keyLabel = computed<string>(() => {
  if (keyForm.value?.kind === 'add') return tt('Additional API key')
  if (keyForm.value?.kind === 'replace') return tt('Replacement API key')
  return tt('New API key for {0}', [props.provider.name])
})

function canEditKey(target: KeyTarget): boolean {
  if (!props.provider.editable) return false
  if (target.kind === 'add') return !props.preset?.cloud
  if (target.kind === 'primary') return !!props.preset
  return !!props.provider.credentials?.some(c => c.id === target.id)
}

const keys = {
  edit(target: KeyTarget) {
    if (keyForm.value?.pending || !canEditKey(target)) return
    if (target.kind !== 'replace' && keyForm.value?.kind === target.kind) {
      keyForm.value = undefined
      return
    }
    keyForm.value = { ...target, providerId: props.provider.id, apiKey: '', label: '' }
  },

  async submit() {
    const draft = keyForm.value
    if (!draft || draft.pending || draft.providerId !== props.provider.id || !canEditKey(draft)) return
    const apiKey = draft.apiKey.trim()
    if (!apiKey) return
    draft.pending = true
    try {
      const ok = await props.commit(() => {
        if (draft.kind === 'primary') return store.update(draft.providerId, { apiKey })
        if (draft.kind === 'add') return store.addCredential(draft.providerId, apiKey, draft.label.trim())
        return store.updateCredential(draft.providerId, draft.id, { apiKey })
      }, draft.kind === 'primary' ? 'primary' : 'credential')
      if (ok && keyForm.value === draft) keyForm.value = undefined
    } finally {
      draft.pending = false
    }
  },

  toggle(credential: ProviderCredentialView) {
    if (!props.provider.editable) return
    return props.commit(() => store.updateCredential(props.provider.id, credential.id, { enabled: !credential.enabled }), 'credential')
  },

  remove(credential: ProviderCredentialView) {
    if (!props.provider.editable) return
    return props.commit(() => store.deleteCredential(props.provider.id, credential.id), 'credential')
  }
}

watch(() => {
  const draft = keyForm.value
  return draft && (draft.providerId !== props.provider.id || !canEditKey(draft))
}, (expired) => {
  if (expired) keyForm.value = undefined
})

defineExpose({
  edit: keys.edit,
  mode: computed(() => keyForm.value?.kind),
  pending: computed(() => keyForm.value?.pending)
})
</script>

<template>
  <div
    v-if="provider.credentials?.length"
    class="flex flex-col gap-1 pr-3 pb-2.5 pl-[52px] max-sm:pl-3"
  >
    <div
      v-for="c in provider.credentials"
      :key="c.id"
      class="flex flex-wrap items-center gap-2 text-[11.5px]"
    >
      <span class="text-strong">{{ c.label || tt('API key') }}</span>
      <span class="font-mono text-muted">{{ c.hint }}</span>
      <span :class="c.status === 'active' ? 'text-ok' : 'text-muted'">{{ tt(c.status) }}</span>
      <template v-if="provider.editable">
        <UiButton
          size="sm"
          :disabled="keyForm?.pending"
          :aria-expanded="keyForm?.kind === 'replace' && keyForm.id === c.id"
          @click="keys.edit({ kind: 'replace', id: c.id })"
        >
          {{ tt('Replace') }}
        </UiButton>
        <UiButton
          size="sm"
          @click="keys.toggle(c)"
        >
          {{ c.enabled ? tt('Disable') : tt('Enable') }}
        </UiButton>
        <UiButton
          size="sm"
          tone="danger"
          @click="keys.remove(c)"
        >
          {{ tt('Delete') }}
        </UiButton>
      </template>
    </div>
  </div>

  <form
    v-if="keyForm"
    class="flex gap-2 pr-3 pb-2.5 pl-[52px] max-sm:pl-3"
    :class="{ 'flex-wrap': keyForm.kind === 'add' }"
    @submit.prevent="keys.submit"
  >
    <UiInput
      v-if="keyForm.kind === 'add'"
      v-model="keyForm.label"
      :disabled="keyForm.pending"
      :aria-label="tt('Key label')"
      :placeholder="tt('Label (optional)')"
      class="w-full bg-default"
    />
    <UiInput
      v-model="keyForm.apiKey"
      type="password"
      autocomplete="off"
      :disabled="keyForm.pending"
      :aria-label="keyLabel"
      :placeholder="tt('New API key')"
      class="w-full bg-default"
    />
    <UiButton
      size="sm"
      type="submit"
      variant="primary"
      :disabled="!keyForm.apiKey.trim() || keyForm.pending"
    >
      {{ keyForm.kind === 'add' ? tt('Add key') : tt('Save') }}
    </UiButton>
  </form>
</template>
