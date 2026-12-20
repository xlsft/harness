<script setup lang="ts">
import { errorText } from '~/lib/error'

import { useProviderCatalog } from '~/composables/settings/useProviderCatalog'
import type { ProviderGroupName, ProviderList } from '~/lib/providers/types'

const providersStore = useProvidersStore()
const deviceStore = useDeviceStore()
const props = defineProps<{ serverOnly?: boolean, group: Exclude<ProviderGroupName, 'search'> }>()
const emit = defineEmits<{ changed: [list: ProviderList] }>()

const { list, presets, loading, error, refresh } = useProviderCatalog(props.group, value => emit('changed', value))

if (props.serverOnly && props.group === 'llm' && import.meta.client) {
  const url = new URL(window.location.href)
  if (url.searchParams.get('subscription') === 'failed') {
    error.value = tt('Could not connect the subscription. Check your plan permissions and try again.')
    url.searchParams.delete('subscription')
    window.history.replaceState(window.history.state, '', url)
  }
}

// Reloads the providers and the model catalog after a change.
async function changed() {
  await refresh()
  try {
    if (!props.serverOnly && providersStore.connected) await deviceStore.refreshModels()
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
    const r = await providersStore.refreshModelPrices({})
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

const page = computed(() => ({
  presets: presets.value.presets.filter(p => p.group === props.group),
  protocols: presets.value.protocols.filter(p => p.group === props.group),
  providers: list.value.providers.filter(p => p.group === props.group)
}))
</script>

<template>
  <UiSettingsSection
    :title="group === 'llm' ? tt('Models') : tt('Classifiers')"
    :description="group === 'classifier' ? tt('Choose who reviews commands and edits before Auto mode runs them.') : tt('Connect providers and choose which models handle chats, titles and background work.')"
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
    <SettingsLoader v-if="loading" />

    <template v-else>
      <SettingsProviderGroup
        :error="error"
        :device="group === 'llm' && !serverOnly"
        :group="group"
        :presets="page.presets"
        :providers="page.providers"
        :can-manage-global="list.canManageGlobal"
        :custom-description="group === 'llm' ? tt('Any compatible API: you set the protocol, URL, key and headers.') : tt('A decision model or policy webhook of your own.')"
        :refresh="changed"
        @error="error = $event"
      >
        <template #card="{ provider, preset, fresh, close }">
          <SettingsModelsCard
            :provider="provider"
            :preset="preset"
            :protocols="page.protocols"
            :can-manage-global="list.canManageGlobal"
            :auto-open="fresh"
            @close="close"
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
        <template
          v-if="group === 'llm' && !serverOnly"
          #before
        >
          <SettingsModelsSubscriptions
            variant="connected"
            :empty="!page.providers.length"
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
      <template v-if="group === 'llm'">
        <SettingsModelsTuning
          :server-only="serverOnly"
          :providers="page.providers"
        />
        <div
          v-if="list.canManageGlobal"
          class="my-3 flex flex-wrap items-center gap-2 text-[11.5px] text-muted"
        >
          <span class="flex-1">{{ pricesResult || pricesLine }}</span>
          <UiButton
            size="md"
            :disabled="pricesBusy"
            @click="refreshPrices"
          >
            {{ tt('Refresh prices') }}
          </UiButton>
        </div>
      </template>
    </template>
  </UiSettingsSection>
</template>
