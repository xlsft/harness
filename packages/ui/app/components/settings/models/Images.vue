<script setup lang="ts">
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import type { ImageModelView, ImagePricingView, ImageProviderView, ImagesApi, ImageSettingsView } from '~/lib/images/types'
import { providerTile } from '~/lib/issues/types'
import { PROVIDER_LOGOS } from '~/utils/providerLogos'
import { imageApiLabel } from '~/lib/images/types'
import type { LocalProvider } from '~~/modules/rpc/runtime/localModels'

const imagesStore = useImagesStore()
const modelsStore = useModelsStore()
const providersStore = useProvidersStore()
const props = defineProps<{ serverOnly?: boolean }>()
const preferences = usePreferencesStore()
const store = useSessionStore()

const view = ref<ImageSettingsView | null>(null)
const mine = ref('')
const localProviders = ref<LocalProvider[]>([])
const localOff = ref(false)
const deviceProvider = ref('')
const deviceModel = ref('')
const { submit, run, pending: busy, error } = useFormSubmission(add)
// Provider id → logo key in providerLogos, from the preset each Models provider was connected from.
const icons = ref<Record<string, string>>({})

async function load() {
  view.value = await imagesStore.settings()
  void loadIcons()
  if (props.serverOnly || !imagesStore.connected) return
  mine.value = (await preferences.read()).imageModel
  await store.refreshDeviceSettings()
  const local = await modelsStore.list().catch(() => ({ providers: [], disabledByPolicy: true }))
  localOff.value = local.disabledByPolicy
  // Ollama has no image API.
  localProviders.value = local.providers.filter(p => p.enabled && p.kind !== 'ollama')
  const m = /^local:([^/]+)\/(.+)$/.exec(store.deviceSettings.imageModel)
  deviceProvider.value = m?.[1] ?? ''
  deviceModel.value = m?.[2] ?? ''
}
onMounted(() => run(load))

async function loadIcons() {
  try {
    const [list, presets] = await providersStore.readCatalog()
    const byPreset = Object.fromEntries(presets.presets.map(x => [x.id, x.icon]))
    icons.value = Object.fromEntries(list.providers.map(x => [x.id, byPreset[x.presetId] ?? '']))
  } catch {
    // Monograms of the names, then.
  }
}
function resolveImageApi(api?: string) {
  if (api === 'gemini') return { kind: tt('Gemini and Imagen image models'), example: 'gemini-2.5-flash-image' }
  if (api === 'openrouter') return { kind: tt('Image models through OpenRouter'), example: 'google/gemini-2.5-flash-image' }
  return { kind: tt('OpenAI-compatible image models'), example: 'gpt-image-1' }
}

const tileOf = (p: ImageProviderView) => providerTile(icons.value[p.id] ?? '', p.name, PROVIDER_LOGOS)
const modelsOf = (providerId: string) => (view.value?.models ?? []).filter(m => m.providerId === providerId)
// Models of a provider the list no longer has (removed in Settings > Models) still show, under their provider's name.
// One row per provider that can make images, then models whose provider is gone; each with its models under it.
const groups = computed(() => {
  const v = view.value
  if (!v) return []
  const out = v.providers.map((p) => {
    const models = modelsOf(p.id)
    const { kind } = resolveImageApi(p.api)
    return { key: p.id, provider: p as ImageProviderView | null, name: p.name, models, about: models.length ? tt('{0} · {1} added', [kind, models.length]) : tt('{0} · none added yet', [kind]) }
  })
  if (orphans.value.length) out.push({ key: '', provider: null, name: orphans.value[0]!.providerName || tt('Removed provider'), models: orphans.value, about: tt('Its provider is no longer in Settings > Models') })
  return out
})
const orphans = computed(() => (view.value?.models ?? []).filter(m => !view.value?.providers.some(p => p.id === m.providerId)))

const usable = computed(() => (view.value?.models ?? []).filter(m => m.usable && m.enabled))
const nameOf = (id: string) => view.value?.models.find(m => m.id === id)?.name ?? id
const defaultName = computed(() => view.value?.defaultModel ? nameOf(view.value.defaultModel) : '')
const myOptions = computed(() => [
  { value: '', label: tt('Server default'), hint: defaultName.value || tt('none') },
  ...usable.value.map(m => ({ value: m.id, label: m.name, hint: m.providerName }))
])
const defaultOptions = computed(() => [
  { value: '', label: tt('None') },
  ...(view.value?.models ?? []).filter(m => !m.personal && m.enabled).map(m => ({ value: m.id, label: m.name, hint: m.providerName }))
])
const deviceProviderOptions = computed(() => [
  { value: '', label: tt('None') },
  ...localProviders.value.map(p => ({ value: p.id, label: p.name || p.id, hint: p.baseUrl }))
])

async function setMine(id: string) {
  await run(async () => {
    mine.value = (await preferences.update({ imageModel: id })).imageModel
  })
}

async function setDevice(clear = false) {
  await run(async () => {
    const id = clear || !deviceProvider.value || !deviceModel.value.trim() ? '' : `local:${deviceProvider.value}/${deviceModel.value.trim()}`
    await store.updateDeviceSettings({ imageModel: id })
    if (clear) {
      deviceProvider.value = ''
      deviceModel.value = ''
    }
  })
}

async function setDefault(id: string) {
  await run(async () => {
    const d = await imagesStore.setDefault(id)
    if (view.value) view.value.defaultModel = d
  })
}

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

async function patchModel(m: ImageModelView, patch: Parameters<ImagesApi['update']>[1]) {
  await run(async () => {
    const next = await imagesStore.update(m.id, patch)
    if (view.value) view.value.models = view.value.models.map(x => x.id === m.id ? next : x)
  })
}
async function remove(m: ImageModelView) {
  await run(async () => {
    await imagesStore.remove(m.id)
    await load()
  })
}

const IMAGE_PRICE_FIELDS = [
  { key: 'perImage', label: tt('Per image, USD') },
  { key: 'input', label: tt('Input per 1M tokens') },
  { key: 'output', label: tt('Output per 1M tokens') }
] as const
type ImagePriceDraft = { id: string } & Record<keyof ImagePricingView, string>
const pricing = ref<ImagePriceDraft | null>(null)

function editPrice(model: ImageModelView) {
  const next = { id: model.id, perImage: '', input: '', output: '' }
  for (const { key } of IMAGE_PRICE_FIELDS) next[key] = String(model.pricing?.[key] ?? 0)
  pricing.value = next
}

async function savePrice(model: ImageModelView) {
  if (!pricing.value) return
  const next: ImagePricingView = { perImage: 0, input: 0, output: 0 }
  for (const { key } of IMAGE_PRICE_FIELDS) next[key] = Number(pricing.value[key]) || 0
  await patchModel(model, { pricing: next })
  if (!error.value) pricing.value = null
}

// Adding a model, under the provider whose "Add model" was pressed.
function createDraft(providerId = '') {
  return { providerId, upstreamModel: '', name: '', perImage: '', roles: [] as string[] }
}
const draft = ref<ReturnType<typeof createDraft>>(createDraft())
const draftProvider = computed(() => view.value?.providers.find(p => p.id === draft.value.providerId))
const addFields = computed(() => [
  { key: 'upstreamModel', label: tt('Model id at the provider'), placeholder: resolveImageApi(draftProvider.value?.api).example },
  { key: 'name', label: tt('Name'), placeholder: tt('Shown in pickers (optional)') },
  { key: 'perImage', label: tt('Price per image, USD'), placeholder: tt('Approximate default when empty') }
] as const)

async function add() {
  const { providerId, upstreamModel, name, perImage, roles } = draft.value
  const amount = Number(perImage)
  await imagesStore.add({
    providerId,
    upstreamModel: upstreamModel.trim(),
    name: name.trim() || undefined,
    roles: draftProvider.value?.personal ? undefined : roles,
    pricing: perImage.trim() && Number.isFinite(amount) ? { perImage: amount, input: 0, output: 0 } : undefined
  })
  draft.value = createDraft()
  view.value = await imagesStore.settings()
}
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
            @update:model-value="setMine(String($event ?? ''))"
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
            v-model="deviceProvider"
            :options="deviceProviderOptions"
            :aria-label="tt('Local provider')"
            :disabled="busy"
          />
          <UiInput
            v-if="deviceProvider"
            v-model="deviceModel"
            size="regular"
            class="w-full bg-default"
            :placeholder="tt('Model name on that server')"
            :aria-label="tt('Local image model')"
          />
          <div class="flex gap-2">
            <UiButton
              size="sm"
              :disabled="busy || (!!deviceProvider && !deviceModel.trim())"
              @click="setDevice()"
            >
              {{ tt('Save') }}
            </UiButton>
            <UiButton
              v-if="store.deviceSettings.imageModel"
              size="sm"
              tone="muted"
              :disabled="busy"
              @click="setDevice(true)"
            >
              {{ tt('Clear') }}
            </UiButton>
          </div>
          <span
            v-if="store.deviceSettings.imageModel"
            class="set-desc"
          >{{ tt('In use here: {0}', [store.deviceSettings.imageModel]) }}</span>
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
            @update:model-value="setDefault(String($event ?? ''))"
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
              @click="draft = createDraft(g.provider.id)"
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
              <label
                v-for="field in addFields"
                :key="field.key"
                class="flex flex-col gap-1 text-[11.5px] text-muted"
              >
                {{ field.label }}
                <UiInput
                  v-model="draft[field.key]"
                  size="regular"
                  class="w-full bg-default"
                  :placeholder="field.placeholder"
                  :required="field.key === 'upstreamModel'"
                  :inputmode="field.key === 'perImage' ? 'decimal' : undefined"
                />
              </label>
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
                @click="draft.providerId = ''"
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
                <label
                  v-for="field in IMAGE_PRICE_FIELDS"
                  :key="field.key"
                  class="flex flex-col gap-1 text-[11px] text-muted"
                >
                  {{ field.label }}
                  <UiInput
                    v-model="pricing[field.key]"
                    size="regular"
                    class="w-full bg-default"
                    inputmode="decimal"
                  />
                </label>
                <div class="col-span-3 flex gap-2">
                  <UiButton
                    size="sm"
                    variant="primary"
                    :disabled="busy"
                    @click="savePrice(m)"
                  >
                    {{ tt('Save price') }}
                  </UiButton>
                  <UiButton
                    size="sm"
                    tone="muted"
                    @click="pricing = null"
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
                @update:model-value="patchModel(m, { roles: $event })"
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
                @click="editPrice(m)"
              >
                {{ tt('Price') }}
              </UiButton>
              <UiToggle
                :model-value="m.enabled"
                :label="tt('Enabled')"
                :disabled="busy"
                @update:model-value="patchModel(m, { enabled: $event })"
              />
              <UiIconButton
                icon="x"
                :label="tt('Remove {0}', [m.name])"
                :size="26"
                :disabled="busy"
                @click="remove(m)"
              />
            </div>
          </div>
        </div>
      </div>
    </template>
  </UiSettingsSection>
</template>
