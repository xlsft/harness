<script setup lang="ts">
import type { LocalProvider } from '~~/modules/rpc/runtime/localModels'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'

const props = defineProps<{ provider?: LocalProvider }>()
const emit = defineEmits<{ close: [], saved: [provider: LocalProvider], removed: [id: string] }>()
const models = useModelsStore()
const session = useSessionStore()
const draft = ref({ name: props.provider?.name ?? '', baseUrl: props.provider?.baseUrl ?? '', apiKey: '' })
const legacy = props.provider && props.provider.kind !== 'images'
const { pending, error, submit, run } = useFormSubmission(async () => {
  const input = { name: draft.value.name.trim(), baseUrl: draft.value.baseUrl.trim(), apiKey: draft.value.apiKey.trim() || undefined }
  const result = props.provider ? await models.update(props.provider.id, input) : await models.add({ ...input, kind: 'images' })
  emit('saved', result)
})

async function disconnect() {
  const id = props.provider?.id
  if (!id || legacy) return false
  let removed = false
  await run(async () => {
    if (session.deviceSettings.imageModel.startsWith('local:' + id + '/')) await session.updateDeviceSettings({ imageModel: '' })
    await models.remove(id)
    removed = true
    emit('removed', id)
  })
  return removed
}
</script>

<template>
  <SettingsAddDialog
    :title="provider?.name || tt('Local Image Model')"
    :busy="pending"
    :error="error"
    @close="emit('close')"
  >
    <p
      v-if="legacy"
      class="set-desc"
    >
      {{ tt('This device still uses a connection from Models. Add a local image model to manage it separately.') }}
    </p>
    <form
      v-else
      class="flex flex-col gap-3"
      @submit.prevent="submit"
    >
      <p class="set-desc">
        {{ tt('Enter the OpenAI-compatible URL for your local image model. Select it in Defaults and enter its model ID.') }}
      </p>
      <UiField
        v-model="draft.name"
        :label="tt('Name')"
      />
      <UiField
        v-model="draft.baseUrl"
        required
        :label="tt('Base URL')"
        placeholder="http://localhost:8080/v1"
      />
      <UiField
        v-model="draft.apiKey"
        type="password"
        autocomplete="new-password"
        :label="tt('API key')"
        :placeholder="provider?.hasApiKey ? tt('Leave blank to keep the current key') : tt('Optional')"
      />
      <div class="flex items-center justify-end gap-2">
        <SettingsProviderRemove
          v-if="provider"
          :target="provider.name"
          :action="tt('Disconnect')"
          :warning="tt('Removes the local endpoint and its key from this device.')"
          :remove="disconnect"
        />
        <UiButton
          size="md"
          variant="primary"
          type="submit"
          :disabled="pending || !draft.baseUrl.trim()"
        >
          {{ provider ? tt('Save') : tt('Connect') }}
        </UiButton>
      </div>
    </form>
  </SettingsAddDialog>
</template>
