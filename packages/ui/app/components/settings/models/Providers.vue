<script setup lang="ts">
import { errorText } from '~/lib/error'

// Settings > Models or Settings > Classifiers (`group`): where models, or auto-mode decisions, come from.
// Lists the presets the server offers (connect with just a key) and then custom providers; on Models each
// enabled model carries its default effort, under a Defaults block (the model per role). A connection is the user's own, or, for admins who choose so, everyone's; classifier
// providers are server-wide (admins), and so is the default classifier, which each user may override for
// themselves. Keys are write-only. Changes refresh the model catalog, so the Models section follows.
import type { PresetList, ProviderGroupName, ProviderList } from '~/lib/providers/types'

const providersStore = useProvidersStore()
const deviceStore = useDeviceStore()
const props = defineProps<{ group: Exclude<ProviderGroupName, 'search'> }>()
const emit = defineEmits<{ changed: [list: ProviderList] }>()

const list = ref<ProviderList>({ providers: [], types: [], canManageGlobal: false })
const presets = ref<PresetList>({ presets: [], protocols: [] })
const loading = ref(true)
const error = ref('')

async function load() {
  try {
    const [l, p] = await Promise.all([providersStore.list(), presets.value.presets.length ? Promise.resolve(presets.value) : providersStore.presets()])
    list.value = l
    presets.value = p
    error.value = ''
    emit('changed', l)
    await classifier?.load(l.canManageGlobal)
  } catch (e) {
    error.value = errorText(e)
  } finally {
    loading.value = false
  }
}
onMounted(load)

// Reloads the providers and the model catalog after a change.
async function changed() {
  error.value = ''
  await load()
  try {
    if (providersStore.connected) await deviceStore.refreshModels()
  } catch {
    // The catalog refreshes on the next start.
  }
}

// Admins: fetch the model price catalog now. Prices otherwise refresh by themselves, once a day.
const pricesBusy = ref(false)
const pricesResult = ref('')
async function refreshPrices() {
  pricesBusy.value = true
  pricesResult.value = ''
  try {
    const r = await providersStore.refreshModelPrices()
    const held = r.held ? `, ${r.held} held for review` : ''
    pricesResult.value = r.ok ? `${r.message}: ${r.updated} updated${held}` : r.message
    await changed()
  } catch (e) {
    error.value = errorText(e)
  } finally {
    pricesBusy.value = false
  }
}
const pricesLine = computed(() => {
  const c = list.value.priceCatalog
  if (!c?.enabled) return 'The price catalog is off on this server; prices come from provider lists and presets.'
  if (!c.updatedAt) return 'Model prices follow the catalog at models.dev once a day; it has not been fetched yet.'
  return `Model prices follow the catalog at models.dev once a day; last fetched ${new Date(c.updatedAt).toLocaleString()}.`
})

const PAGES = {
  llm: {
    title: tt('Models'),
    sub: 'Services whose models you chat with. Connect one with its API key, switch on the models you want, and set each model\'s default effort. Keys are stored encrypted and never shown again; admins can see that a key is set but cannot read or use yours.'
  },
  classifier: {
    title: tt('Auto mode checks'),
    sub: 'In auto mode, these decide whether a command or edit is safe to run without asking you. Admins connect them and choose the default for everyone; you can pick another one for yourself.'
  }
} as const

// The classifier in use and its fallback model: the server default (admins) and the caller's own choice.
const classifier = props.group === 'classifier' ? useClassifierStore() : undefined
if (classifier) {
  watch(() => classifier.error, (message) => {
    if (message) error.value = message
  })
}

const page = computed(() => ({
  ...PAGES[props.group],
  presets: presets.value.presets.filter(p => p.group === props.group),
  protocols: presets.value.protocols.filter(p => p.group === props.group),
  providers: list.value.providers.filter(p => p.group === props.group)
}))
</script>

<template>
  <UiSettingsSection
    :title="page.title"
    :description="page.sub"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
      :dismiss-label="tt('Dismiss')"
      @dismiss="error = ''"
    >
      {{ error }}
    </UiNotice>
    <p
      v-if="loading"
      class="m-0 py-4 text-[12.5px] text-muted"
    >
      {{ tt('Loading…') }}
    </p>

    <template v-else>
      <SettingsModelsTuning
        v-if="group === 'llm'"
        :providers="page.providers"
      />
      <SettingsModelsSlots
        v-if="group === 'llm'"
        :providers="list.providers"
      />
      <div
        v-if="group === 'llm' && list.canManageGlobal"
        class="mb-3 flex flex-wrap items-center gap-2 text-[11.5px] text-muted"
      >
        <span class="flex-1">{{ pricesResult || pricesLine }}</span>
        <UiButton
          size="sm"
          :disabled="pricesBusy"
          @click="refreshPrices"
        >
          {{ tt('Refresh prices') }}
        </UiButton>
      </div>
      <SettingsProviderGroup
        :group="group"
        :presets="page.presets"
        :providers="page.providers"
        :can-manage-global="list.canManageGlobal"
        :custom-description="group === 'llm' ? tt('Any compatible API: you set the protocol, URL, key and headers.') : tt('A decision model or policy webhook of your own.')"
        :refresh="() => void changed()"
        @error="error = $event"
      >
        <template #card="{ provider, preset, fresh }">
          <SettingsModelsCard
            :provider="provider"
            :preset="preset"
            :protocols="page.protocols"
            :can-manage-global="list.canManageGlobal"
            :auto-open="fresh"
            @changed="changed"
            @error="error = $event"
          />
        </template>
        <template #custom="{ busy, create, cancel }">
          <SettingsModelsCustom
            :group="group"
            :protocols="page.protocols"
            :can-manage-global="list.canManageGlobal"
            :busy="busy"
            @create="create"
            @cancel="cancel"
          />
        </template>
        <!-- Classifiers: the chat model that decides when no classifier is in use or it is unsure. -->
        <template
          v-if="group === 'classifier'"
          #rows
        >
          <SettingsModelsClassifier
            :providers="list.providers"
            :can-manage-global="list.canManageGlobal"
          />
        </template>
      </SettingsProviderGroup>
    </template>
  </UiSettingsSection>
</template>
