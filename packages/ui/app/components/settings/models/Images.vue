<script setup lang="ts">
import { useImageSettings } from '~/composables/settings/useImageSettings'
import type { ImageModelView, ImagePricingView, ImageProviderView } from '~/lib/images/types'
import { providerTile } from '~/lib/issues/types'
import { PROVIDER_LOGOS } from '~/utils/providerLogos'
import { imageApiLabel } from '~/lib/images/types'

const props = defineProps<{ serverOnly?: boolean }>()
const {
  view, draft, provider: draftProvider, pricing, priceFields, editors, submit, pending: busy, error,
  mine, icons, localProviders, localOff, device, activeDeviceModel, actions
} = useImageSettings(props)

function resolveImageApi(api?: string) {
  if (api === 'gemini') return { kind: tt('Gemini and Imagen image models'), example: 'gemini-2.5-flash-image' }
  if (api === 'openrouter') return { kind: tt('Image models through OpenRouter'), example: 'google/gemini-2.5-flash-image' }
  return { kind: tt('OpenAI-compatible image models'), example: 'gpt-image-1' }
}

const tileOf = (p: ImageProviderView) => providerTile(icons.value[p.id] ?? '', p.name, PROVIDER_LOGOS)
const groups = computed(() => {
  const catalog = view.value
  if (!catalog) return []
  const rows = new Map(catalog.providers.map(p => [p.id, [] as ImageModelView[]]))
  const orphans: ImageModelView[] = []
  for (const model of catalog.models) {
    const group = rows.get(model.providerId) ?? orphans
    group.push(model)
  }
  const out = catalog.providers.map((p) => {
    const models = rows.get(p.id)!
    const { kind } = resolveImageApi(p.api)
    return { key: p.id, provider: p as ImageProviderView | null, name: p.name, models, about: models.length ? tt('{0} · {1} added', [kind, models.length]) : tt('{0} · none added yet', [kind]) }
  })
  if (orphans.length) out.push({ key: '', provider: null, name: orphans[0]!.providerName || tt('Removed provider'), models: orphans, about: tt('Its provider is no longer in Settings > Models') })
  return out
})

const modelOption = (model: ImageModelView) => ({ value: model.id, label: model.name, hint: model.providerName })
const nameOf = (id: string) => view.value?.models.find(m => m.id === id)?.name ?? id
const defaultName = computed(() => view.value?.defaultModel ? nameOf(view.value.defaultModel) : '')
const myOptions = computed(() => [
  { value: '', label: tt('Server default'), hint: defaultName.value || tt('none') },
  ...(view.value?.models ?? []).filter(m => m.usable && m.enabled).map(modelOption)
])
const defaultOptions = computed(() => [
  { value: '', label: tt('None') },
  ...(view.value?.models ?? []).filter(m => !m.personal && m.enabled).map(modelOption)
])
const localOptions = computed(() => [
  { value: '', label: tt('None') },
  ...localProviders.value.map(p => ({ value: p.id, label: p.name || p.id, hint: p.baseUrl }))
])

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

const addFields = computed(() => [
  { key: 'upstreamModel', label: tt('Model id at the provider'), placeholder: resolveImageApi(draftProvider.value?.api).example },
  { key: 'name', label: tt('Name'), placeholder: tt('Shown in pickers (optional)') },
  { key: 'perImage', label: tt('Price per image, USD'), placeholder: tt('Approximate default when empty') }
] as const)
</script>

<template>
  <UiSettingsSection
    :title="tt('Images')"
    :description="tt('The model the agent uses to make images (the ImageGenerate tool). Without one, sessions have no such tool.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>
    <template v-if="view">
      <UiSettingsRow
        v-if="!serverOnly"
        variant="wide"
        :label="tt('Your image model')"
        :description="tt('On all your devices. Server default follows what the administrator chose.')"
      >
        <div class="w-[300px] shrink-0 max-sm:w-full">
          <UiSelect
            :model-value="mine"
            :options="myOptions"
            :aria-label="tt('Your image model')"
            :disabled="busy"
            @update:model-value="actions.setMine(String($event ?? ''))"
          />
        </div>
      </UiSettingsRow>

      <UiSettingsRow
        v-if="!serverOnly && !localOff"
        variant="wide"
        :label="tt('On this device')"
        :description="tt('A local OpenAI-compatible server with an images endpoint. Kept on this device only; it wins over your image model here.')"
      >
        <div class="flex w-[300px] shrink-0 flex-col gap-2 max-sm:w-full">
          <UiSelect
            v-model="device.provider"
            :options="localOptions"
            :aria-label="tt('Local provider')"
            :disabled="busy"
          />
          <UiInput
            v-if="device.provider"
            v-model="device.model"
            size="regular"
            class="w-full bg-default"
            :placeholder="tt('Model name on that server')"
            :aria-label="tt('Local image model')"
          />
          <div class="flex gap-2">
            <UiButton
              size="sm"
              :disabled="busy || (!!device.provider && !device.model.trim())"
              @click="actions.setDevice()"
            >
              {{ tt('Save') }}
            </UiButton>
            <UiButton
              v-if="activeDeviceModel"
              size="sm"
              tone="muted"
              :disabled="busy"
              @click="actions.setDevice(true)"
            >
              {{ tt('Clear') }}
            </UiButton>
          </div>
          <span
            v-if="activeDeviceModel"
            class="set-desc"
          >{{ tt('In use here: {0}', [activeDeviceModel]) }}</span>
        </div>
      </UiSettingsRow>

      <UiSettingsRow
        variant="wide"
        :label="tt('Server default')"
        :description="view.canManage ? tt('For everyone who has not picked a model and may use this one.') : tt('Chosen by the administrator.')"
      >
        <div
          v-if="view.canManage"
          class="w-[300px] shrink-0 max-sm:w-full"
        >
          <UiSelect
            :model-value="view.defaultModel"
            :options="defaultOptions"
            :aria-label="tt('Server default image model')"
            :disabled="busy"
            @update:model-value="actions.setDefault(String($event ?? ''))"
          />
        </div>
        <span
          v-else
          class="text-[12.5px]"
          :class="defaultName ? 'text-strong' : 'text-muted'"
        >{{ defaultName || tt('None') }}</span>
      </UiSettingsRow>

      <h3 class="m-0 mt-6 text-[13px] font-semibold text-strong">
        {{ tt('Image models') }}
      </h3>
      <p class="m-0 mt-1 mb-3 text-[12px] text-muted">
        {{ tt('They run on the providers you connected in Settings > Models, with the same keys. Prices are approximate until you set them.') }}
      </p>
      <p
        v-if="!groups.length"
        class="m-0 text-[12px] text-muted"
      >
        {{ tt('Connect an OpenAI, Gemini, OpenRouter or other OpenAI-compatible provider in Settings > Models to add image models.') }}
      </p>
      <div
        v-else
        class="overflow-hidden border border-default"
      >
        <div
          v-for="(g, gi) in groups"
          :key="g.key"
          class="flex flex-col"
          :class="{ 'border-t border-default': gi > 0 }"
        >
          <div class="flex items-center gap-3 px-3 py-2.5">
            <UiMonogram
              :text="g.provider ? tileOf(g.provider) : 'PR'"
              :dim="!g.models.length"
            />
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex items-center gap-2 text-[12.5px] text-strong">
                {{ g.name }}
                <span
                  v-if="g.provider?.personal"
                  class="text-[11px] text-muted"
                >{{ tt('yours') }}</span>
              </span>
              <span class="truncate text-[11.5px] text-muted">{{ g.about }}</span>
            </span>
            <UiButton
              v-if="g.provider && draft.providerId !== g.provider.id"
              size="sm"
              :disabled="busy"
              @click="editors.start(g.provider.id)"
            >
              <UiIcon
                name="plus"
                :size="12"
              />{{ tt('Add model') }}
            </UiButton>
          </div>
          <form
            v-if="g.provider && draft.providerId === g.provider.id"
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
              v-if="draftProvider && !draftProvider.personal"
              v-model="draft.roles"
              :roles="view.roles"
              :label="tt('Only for (none: everyone):')"
            />
            <div class="flex justify-end gap-2">
              <UiButton
                size="md"
                @click="editors.start()"
              >
                {{ tt('Cancel') }}
              </UiButton>
              <UiButton
                size="md"
                variant="primary"
                type="submit"
                :disabled="busy || !draft.providerId || !draft.upstreamModel.trim()"
              >
                {{ tt('Add model') }}
              </UiButton>
            </div>
          </form>
          <div
            v-for="m in g.models"
            :key="m.id"
            class="flex items-start gap-3 border-t border-default py-2.5 pr-3 pl-[52px] max-sm:flex-col max-sm:pl-3"
          >
            <div class="set-label min-w-0 flex-1">
              <span class="flex items-center gap-2">
                <UiIcon
                  name="image"
                  :size="13"
                />
                {{ m.name }}
                <span
                  v-if="!m.usable && m.enabled"
                  class="text-[11px] text-muted"
                >{{ tt('(not for your role)') }}</span>
              </span>
              <span class="set-desc">{{ m.providerName }} · {{ m.upstreamModel }} · {{ imageApiLabel(m.api) }}{{ m.edits ? '' : ` · ${tt('text only')}` }}</span>
              <span class="set-desc">{{ priceText(m.pricing) }}<template v-if="!m.personal"> · {{ rolesText(m) }}</template></span>
              <div
                v-if="pricing?.id === m.id"
                class="mt-2 grid grid-cols-3 gap-2"
              >
                <UiField
                  v-for="field in priceFields"
                  :key="field.key"
                  v-model="pricing[field.key]"
                  :label="field.label"
                  inputmode="decimal"
                />
                <div class="col-span-3 flex gap-2">
                  <UiButton
                    size="sm"
                    variant="primary"
                    :disabled="busy"
                    @click="editors.savePrice"
                  >
                    {{ tt('Save price') }}
                  </UiButton>
                  <UiButton
                    size="sm"
                    tone="muted"
                    @click="pricing = undefined"
                  >
                    {{ tt('Cancel') }}
                  </UiButton>
                </div>
              </div>
              <SettingsModelsImageRoles
                v-if="m.editable && view.canManage && !m.personal"
                class="mt-2"
                :roles="view.roles"
                :label="tt('Who may use it:')"
                :aria-label="tt('Who may use it')"
                :model-value="m.roles"
                :disabled="busy"
                @update:model-value="editors.patch(m.id, { roles: $event })"
              />
            </div>
            <div
              v-if="m.editable"
              class="flex shrink-0 items-center gap-2"
            >
              <UiButton
                size="sm"
                tone="muted"
                :disabled="busy"
                @click="editors.editPrice(m)"
              >
                {{ tt('Price') }}
              </UiButton>
              <UiToggle
                :model-value="m.enabled"
                :label="tt('Enabled')"
                :disabled="busy"
                @update:model-value="editors.patch(m.id, { enabled: $event })"
              />
              <UiIconButton
                icon="x"
                :label="tt('Remove {0}', [m.name])"
                :size="26"
                :disabled="busy"
                @click="actions.remove(m.id)"
              />
            </div>
          </div>
        </div>
      </div>
    </template>
  </UiSettingsSection>
</template>
