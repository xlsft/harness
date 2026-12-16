<script setup lang="ts">
import type { useImageModelEditors } from '~/composables/settings/useImageModelEditors'
import { imageApiLabel, type ImageModelPatch, type ImageModelView, type ImagePricingView } from '~/lib/images/types'

defineProps<{
  model: ImageModelView
  roles: string[]
  canManage: boolean
  busy: boolean
  price: ReturnType<typeof useImageModelEditors>['price']
}>()
const emit = defineEmits<{ patch: [patch: ImageModelPatch], remove: [] }>()

function priceText(p: ImagePricingView | null) {
  if (!p) return tt('No price: requests count no cost')
  const parts: string[] = []
  if (p.perImage) parts.push(tt('${0} per image', [p.perImage]))
  if (p.input || p.output) parts.push(tt('${0} in / ${1} out per 1M tokens', [p.input, p.output]))
  return parts.join(' + ') || tt('Free')
}
function rolesText(m: ImageModelView) {
  return m.roles.length ? tt('Only {0}', [m.roles.join(', ')]) : tt('Everyone')
}
</script>

<template>
  <div
    class="flex items-start gap-3 border-t border-default py-2.5 pr-3 pl-[52px] max-sm:flex-col max-sm:pl-3"
  >
    <div class="set-label min-w-0 flex-1">
      <span class="flex items-center gap-2">
        <UiIcon
          name="image"
          :size="13"
        />
        {{ model.name }}
        <span
          v-if="!model.usable && model.enabled"
          class="text-[11px] text-muted"
        >{{ tt('(not for your role)') }}</span>
      </span>
      <span class="set-desc">{{ model.providerName }} · {{ model.upstreamModel }} · {{ imageApiLabel(model.api) }}{{ model.edits ? '' : ` · ${tt('text only')}` }}</span>
      <span class="set-desc">{{ priceText(model.pricing) }}<template v-if="!model.personal"> · {{ rolesText(model) }}</template></span>
      <div
        v-if="price.draft?.id === model.id"
        class="mt-2 grid grid-cols-3 gap-2"
      >
        <UiField
          v-for="field in price.fields"
          :key="field.key"
          :model-value="price.draft[field.key]"
          :label="field.label"
          inputmode="decimal"
          @update:model-value="price.set(model.id, field.key, $event)"
        />
        <div class="col-span-3 flex gap-2">
          <UiButton
            size="sm"
            variant="primary"
            :disabled="busy"
            @click="price.save"
          >
            {{ tt('Save price') }}
          </UiButton>
          <UiButton
            size="sm"
            tone="muted"
            @click="price.cancel()"
          >
            {{ tt('Cancel') }}
          </UiButton>
        </div>
      </div>
      <SettingsModelsImageRoles
        v-if="model.editable && canManage && !model.personal"
        class="mt-2"
        :roles="roles"
        :label="tt('Who may use it:')"
        :aria-label="tt('Who may use it')"
        :model-value="model.roles"
        :disabled="busy"
        @update:model-value="emit('patch', { roles: $event })"
      />
    </div>
    <div
      v-if="model.editable"
      class="flex shrink-0 items-center gap-2"
    >
      <UiButton
        size="sm"
        tone="muted"
        :disabled="busy"
        @click="price.edit(model)"
      >
        {{ tt('Price') }}
      </UiButton>
      <UiToggle
        :model-value="model.enabled"
        :label="tt('Enabled')"
        :disabled="busy"
        @update:model-value="emit('patch', { enabled: $event })"
      />
      <UiIconButton
        icon="x"
        :label="tt('Remove {0}', [model.name])"
        :size="26"
        :disabled="busy"
        @click="emit('remove')"
      />
    </div>
  </div>
</template>
