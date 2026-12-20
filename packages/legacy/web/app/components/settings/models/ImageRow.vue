<script setup lang="ts">
import type { useImageModelEditors } from '~/composables/settings/useImageModelEditors'
import type { ImageModelPatch, ImageModelView } from '~/lib/images/types'

const props = defineProps<{
  model: ImageModelView
  details: boolean
  personalDefault: boolean | undefined
  isDefault: boolean
  roles: string[]
  canManage: boolean
  busy: boolean
  remove: () => Promise<boolean>
  price: ReturnType<typeof useImageModelEditors>['price']
}>()
const emit = defineEmits<{ open: [], back: [], prefer: [value: boolean], patch: [patch: ImageModelPatch] }>()

const menu = ref(false)
const removing = ref(false)

const editing = computed(() => props.price.draft?.id === props.model.id)
const rates = computed(() => props.model.rateCard?.rates ?? [])
type Rate = NonNullable<ImageModelView['rateCard']>['rates'][number]

function usd(value: number) {
  return '$' + Number(value.toPrecision(6))
}

function rateText(rate: Rate) {
  const cost = usd(rate.costUsd)
  switch (rate.unit) {
    case 'image': return tt('{0} per image', [cost])
    case 'megapixel': return tt('{0} per MP', [cost])
    case 'request': return tt('{0} per request', [cost])
    case 'token': return tt('{0} / 1M tokens', [usd(rate.costUsd * 1e6)])
    default: return cost + ' / ' + rate.unit.replaceAll('_', ' ')
  }
}

function rateLabel(rate: Rate) {
  const labels: Record<string, string> = {
    output_image: tt('Image output'), input_image: tt('Image input'), input_reference: tt('Reference image'),
    input_text: tt('Text input'), output_text: tt('Text output')
  }
  return [labels[rate.billable] ?? rate.billable, rate.variant, rate.provider].filter(Boolean).join(' · ').replaceAll('_', ' ')
}

const summary = computed(() => {
  const price = props.model.pricing
  if (price) {
    const parts = []
    if (price.perImage) parts.push(tt('{0} per image', [usd(price.perImage)]))
    if (price.input || price.output) parts.push(tt('{0} / 1M tokens', [usd(price.input) + ' / ' + usd(price.output)]))
    return parts.join(' + ') || tt('Free')
  }
  const outputs = rates.value.filter(rate => rate.billable === 'output_image')
  const first = outputs[0]
  if (!first) return tt('Price unavailable')
  if (outputs.some(rate => rate.unit !== first.unit)) return tt('View pricing')
  if (outputs.length > 1) return tt('From {0}', [rateText(outputs.reduce((a, b) => a.costUsd < b.costUsd ? a : b))])
  const input = rates.value.find(rate => rate.billable === 'input_text' && rate.unit === 'token')
  return first.unit === 'token' && input ? usd(input.costUsd * 1e6) + ' / ' + rateText(first) : rateText(first)
})
</script>

<template>
  <div
    class="relative min-w-0"
    :class="details ? 'flex flex-col gap-4' : 'set-tile hover:bg-hover'"
  >
    <div
      v-if="details"
      class="flex items-center gap-2 pr-9"
    >
      <UiIconButton
        icon="arrow-left"
        :label="tt('Back to models')"
        @click="emit('back')"
      />
      <div class="min-w-0">
        <h3 class="break-words text-sm font-semibold text-strong">
          {{ model.name }}
        </h3>
        <p
          v-if="model.upstreamModel !== model.name"
          class="set-desc select-text break-all"
        >
          {{ model.upstreamModel }}
        </p>
      </div>
    </div>
    <button
      v-else
      type="button"
      class="flex h-full min-h-20 w-full flex-col justify-between gap-3 rounded-box px-3.5 py-3 text-left"
      :aria-label="tt('Configure {0}', [model.name])"
      @click="emit('open')"
    >
      <span class="w-full break-words pr-7 text-[13px] font-medium text-strong">
        {{ model.name }}
        <span
          v-if="isDefault"
          class="text-xs text-accent"
        >{{ tt('Default') }}</span>
      </span>
      <span class="flex w-full flex-wrap items-end justify-between gap-1 text-xs text-muted">
        <span v-if="!model.enabled">{{ tt('Disabled') }}</span>
        <span v-else-if="!model.usable">{{ tt('(not for your role)') }}</span>
        <span v-else-if="!model.edits">{{ tt('text only') }}</span>
        <span
          v-else-if="model.roles.length"
          class="truncate"
        >{{ model.roles.join(', ') }}</span>
        <span class="ml-auto text-right tabular-nums">{{ summary }}</span>
      </span>
    </button>
    <div
      v-if="model.editable || (personalDefault !== undefined && model.usable && model.enabled)"
      class="absolute"
      :class="details ? 'top-0 right-0' : 'top-1.5 right-1.5'"
    >
      <UiMenu
        v-model:open="menu"
        :label="tt('Actions for {0}', [model.name])"
      >
        <template #trigger>
          <UiIconButton
            icon="more"
            class="[&_svg]:rotate-90"
            :label="tt('Actions for {0}', [model.name])"
            :size="30"
          />
        </template>
        <UiMenuItem
          v-if="personalDefault !== undefined && model.usable && model.enabled"
          :disabled="busy"
          @click="menu = false; emit('prefer', !personalDefault)"
        >
          {{ personalDefault ? tt('Use server default') : tt('Set as my default') }}
        </UiMenuItem>
        <UiMenuItem
          v-if="!details"
          @click="menu = false; emit('open')"
        >
          {{ tt('Model settings') }}
        </UiMenuItem>
        <template v-if="model.editable">
          <UiMenuItem
            v-if="!details"
            @click="menu = false; emit('open'); price.edit(model)"
          >
            {{ tt('Edit pricing') }}
          </UiMenuItem>
          <UiMenuItem
            :disabled="busy"
            @click="menu = false; emit('patch', { enabled: !model.enabled })"
          >
            {{ model.enabled ? tt('Disable') : tt('Enable') }}
          </UiMenuItem>
          <UiMenuItem
            icon="trash"
            danger
            :disabled="busy"
            :aria-label="tt('Remove {0}', [model.name])"
            @click="menu = false; removing = true"
          >
            {{ tt('Remove model') }}
          </UiMenuItem>
        </template>
      </UiMenu>
    </div>
    <SettingsProviderRemove
      v-if="model.editable"
      v-model:open="removing"
      external
      :target="model.name"
      :action="tt('Remove model')"
      :disabled="busy"
      :warning="model.personal ? tt('This removes your image model.') : tt('This removes the image model for everyone on this server.')"
      :remove="remove"
    />
    <template v-if="details">
      <UiSettingsRow
        v-if="personalDefault !== undefined && model.usable && model.enabled"
        :label="tt('Use by default')"
        :description="tt('Use this model for new chats across your devices unless a local model is selected.')"
      >
        <UiToggle
          :model-value="personalDefault"
          :disabled="busy"
          :label="tt('Use {0} by default', [model.name])"
          @update:model-value="emit('prefer', $event)"
        />
      </UiSettingsRow>
      <div class="set-tile grid min-w-0 gap-3 p-4 text-xs">
        <div class="flex items-center justify-between gap-2">
          <h4 class="text-[13px] font-medium text-strong">
            {{ tt('Pricing') }}
          </h4>
          <UiButton
            v-if="model.editable && !editing"
            size="md"
            :disabled="busy"
            @click="price.edit(model)"
          >
            {{ tt('Edit pricing') }}
          </UiButton>
        </div>
        <p
          v-if="!editing && (model.pricing || !rates.length)"
          class="tabular-nums"
        >
          {{ summary }}
        </p>
        <dl
          v-if="rates.length && !editing"
          class="grid gap-1.5"
        >
          <div
            v-for="(rate, index) in rates"
            :key="index"
            class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3 break-words"
          >
            <dt class="text-muted">
              {{ rateLabel(rate) }}
            </dt>
            <dd class="tabular-nums">
              {{ rateText(rate) }}
            </dd>
          </div>
        </dl>
        <div
          v-if="price.draft && editing"
          class="grid grid-cols-3 gap-2 max-sm:grid-cols-1"
        >
          <UiField
            v-for="field in price.fields"
            :key="field.key"
            :model-value="price.draft[field.key]"
            :label="field.label"
            inputmode="decimal"
            @update:model-value="price.set(model.id, field.key, $event)"
          />
          <div class="col-span-full flex gap-2">
            <UiButton
              size="md"
              variant="primary"
              :disabled="busy"
              @click="price.save"
            >
              {{ tt('Save price') }}
            </UiButton>
            <UiButton
              size="md"
              tone="muted"
              @click="price.cancel()"
            >
              {{ tt('Cancel') }}
            </UiButton>
          </div>
        </div>
      </div>
      <SettingsModelsImageRoles
        v-if="model.editable && canManage && !model.personal"
        class="set-tile p-4"
        :roles="roles"
        :label="tt('Everyone can use this model unless you select specific roles.')"
        :aria-label="tt('Who may use it')"
        :model-value="model.roles"
        :disabled="busy"
        @update:model-value="emit('patch', { roles: $event })"
      />
    </template>
  </div>
</template>
