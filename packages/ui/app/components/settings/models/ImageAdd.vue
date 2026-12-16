<script setup lang="ts">
import type { AddImageModelInput, ImageProviderView } from '~/lib/images/types'

const props = defineProps<{ provider: ImageProviderView, roles: string[], example: string, busy: boolean }>()
const emit = defineEmits<{ submit: [input: AddImageModelInput], cancel: [] }>()
const draft = ref({ upstreamModel: '', name: '', perImage: '', roles: [] as string[] })

function submit() {
  const { upstreamModel, name, perImage, roles } = draft.value
  const amount = Number(perImage)
  emit('submit', {
    providerId: props.provider.id,
    upstreamModel: upstreamModel.trim(),
    name: name.trim() || undefined,
    roles: props.provider.personal ? undefined : roles,
    pricing: perImage.trim() && Number.isFinite(amount) ? { perImage: amount, input: 0, output: 0 } : undefined
  })
}

const addFields = computed(() => [
  { key: 'upstreamModel', label: tt('Model id at the provider'), placeholder: props.example },
  { key: 'name', label: tt('Name'), placeholder: tt('Shown in pickers (optional)') },
  { key: 'perImage', label: tt('Price per image, USD'), placeholder: tt('Approximate default when empty') }
] as const)
</script>

<template>
  <form
    class="flex flex-col gap-2 border-t border-default py-3 pr-3 pl-[52px] max-sm:pl-3"
    :aria-label="tt('Add an image model')"
    @submit.prevent="submit"
  >
    <div class="grid gap-2 sm:grid-cols-2">
      <UiField
        v-for="field in addFields"
        :key="field.key"
        v-model="draft[field.key]"
        :label="field.label"
        :placeholder="field.placeholder"
        :required="field.key === 'upstreamModel'"
        :inputmode="field.key === 'perImage' ? 'decimal' : undefined"
      />
    </div>
    <SettingsModelsImageRoles
      v-if="!provider.personal"
      v-model="draft.roles"
      :roles="roles"
      :label="tt('Only for (none: everyone):')"
    />
    <div class="flex justify-end gap-2">
      <UiButton
        size="md"
        @click="emit('cancel')"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <UiButton
        size="md"
        variant="primary"
        type="submit"
        :disabled="busy || !provider.id || !draft.upstreamModel.trim()"
      >
        {{ tt('Add model') }}
      </UiButton>
    </div>
  </form>
</template>
