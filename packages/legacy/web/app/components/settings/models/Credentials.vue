<script setup lang="ts">
import type { PresetView, ProviderCredentialView, ProviderView } from '~/lib/providers/types'

type KeyTarget = { kind: 'primary' } | { kind: 'add' } | { kind: 'replace', id: string }
type KeyDraft = KeyTarget & { providerId: string, apiKey: string, label: string, pending?: boolean }

const props = defineProps<{
  provider: ProviderView
  testing: boolean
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
    if (props.testing || !draft || draft.pending || draft.providerId !== props.provider.id || !canEditKey(draft)) return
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

  async remove(credential: ProviderCredentialView) {
    if (!props.provider.editable) return false
    return props.commit(() => store.deleteCredential(props.provider.id, credential.id), 'credential')
  }
}

watch(() => {
  const draft = keyForm.value
  return draft && (draft.providerId !== props.provider.id || !canEditKey(draft))
}, (expired) => {
  if (expired) keyForm.value = undefined
})

const primaryListed = computed<boolean>(() => !!props.provider.keyHint && !!props.provider.credentials?.some(c => c.hint === props.provider.keyHint))
</script>

<template>
  <section
    v-if="provider.editable || provider.credentials?.length"
    class="flex flex-col gap-2 border-t border-line px-5 py-3"
  >
    <div class="flex items-center gap-2">
      <h3 class="flex-1 text-[13px] font-semibold text-strong">
        {{ tt('API keys') }}
      </h3>
      <UiButton
        v-if="provider.editable && preset && (!primaryListed || preset.cloud)"
        size="md"
        :disabled="testing || keyForm?.pending"
        @click="keys.edit({ kind: 'primary' })"
      >
        {{ provider.keySet ? tt('Replace key') : tt('Set key') }}
      </UiButton>
      <UiButton
        v-if="provider.editable && !preset?.cloud"
        size="md"
        :disabled="testing || keyForm?.pending"
        @click="keys.edit({ kind: 'add' })"
      >
        <UiIcon
          name="plus"
          :size="13"
        />{{ tt('Add key') }}
      </UiButton>
    </div>
    <p
      v-if="provider.group === 'image'"
      class="set-desc"
    >
      {{ tt('Image requests use the least busy key. If a key runs out of credit, reaches a limit or fails, another enabled key takes over.') }}
    </p>
    <p
      v-if="!preset?.cloud && provider.group === 'llm'"
      class="set-desc"
    >
      {{ tt('Chats use the least busy key and retry with another if access is denied, a rate limit is reached or the service fails.') }}
    </p>
    <p
      v-if="(provider.credentials?.length ?? 0) > 1 && provider.group === 'llm'"
      class="set-desc"
    >
      {{ tt('Remaining balances and plan allowances are added across enabled keys. Keys sharing an account may report the same funds. Spending and budgets apply to the whole provider.') }}
    </p>
    <div
      v-if="provider.credentials?.length"
      class="flex flex-col gap-1"
    >
      <div
        v-for="(c, index) in provider.credentials"
        :key="c.id"
        class="set-tile flex items-center gap-2 px-3 py-2 text-xs"
      >
        <span class="min-w-0 truncate text-strong">{{ c.label || tt('Key {0}', [index + 1]) }}</span>
        <span class="font-mono text-muted">{{ c.hint }}</span>
        <span class="flex-1" />
        <template v-if="provider.editable">
          <UiToggle
            :disabled="testing"
            :model-value="c.enabled"
            :label="tt('Enable {0}', [c.label || c.hint])"
            @update:model-value="keys.toggle(c)"
          />
          <UiIconButton
            icon="edit"
            :size="30"
            :label="tt('Replace {0}', [c.label || c.hint])"
            :disabled="testing || keyForm?.pending"
            @click="keys.edit({ kind: 'replace', id: c.id })"
          />
          <SettingsProviderRemove
            icon
            :target="c.label || c.hint || tt('API key')"
            :action="tt('Delete {0}', [c.label || c.hint])"
            :warning="provider.scope === 'global' ? tt('This key will stop working for everyone on this server.') : tt('This removes this key from your provider.')"
            :disabled="testing"
            :remove="() => keys.remove(c)"
          />
        </template>
        <span
          v-else
          class="text-muted"
        >{{ c.enabled ? tt('Enabled') : tt('Disabled') }}</span>
      </div>
    </div>

    <form
      v-if="keyForm"
      class="flex flex-col gap-3 rounded-box border border-line bg-surface p-3"
      :aria-label="tt('Edit API key')"
      @submit.prevent="keys.submit"
    >
      <label class="flex flex-col gap-1.5 text-xs text-toned">
        {{ keyLabel }}
        <UiInput
          v-model="keyForm.apiKey"
          size="regular"
          type="password"
          autocomplete="off"
          :disabled="testing || keyForm.pending"
          :aria-label="keyLabel"
          :placeholder="tt('Paste API key')"
          class="w-full bg-default"
          autofocus
        />
      </label>
      <label
        v-if="keyForm.kind === 'add'"
        class="flex flex-col gap-1.5 text-xs text-toned"
      >
        {{ tt('Label (optional)') }}
        <UiInput
          v-model="keyForm.label"
          size="regular"
          maxlength="64"
          :disabled="testing || keyForm.pending"
          :aria-label="tt('Key label')"
          :placeholder="tt('e.g. Backup')"
          class="w-full bg-default"
        />
      </label>
      <div class="flex justify-end gap-2">
        <UiButton
          size="md"
          variant="ghost"
          :disabled="testing || keyForm.pending"
          @click="keyForm = undefined"
        >
          {{ tt('Cancel') }}
        </UiButton>
        <UiButton
          size="md"
          type="submit"
          variant="primary"
          :disabled="testing || !keyForm.apiKey.trim() || keyForm.pending"
        >
          {{ keyForm.kind === 'add' ? tt('Add key') : tt('Save') }}
        </UiButton>
      </div>
    </form>
  </section>
</template>
