<script setup lang="ts">
import type { LocalProvider } from '~~/modules/rpc/runtime/localModels'
import type { useImageModelEditors } from '~/composables/settings/useImageModelEditors'
import { useProviderCatalog } from '~/composables/settings/useProviderCatalog'

type Groups = ReturnType<typeof useImageModelEditors>['groups']['value']
const props = defineProps<{ groups: Groups, local?: LocalProvider[] }>()
const emit = defineEmits<{ changed: [], close: [], connected: [provider: LocalProvider], disconnected: [id: string] }>()
defineSlots<{ default(props: { group: Groups[number] }): unknown }>()
const { list, presets, loading, error, refresh } = useProviderCatalog('image')
const providers = computed(() => list.value.providers.filter(p => p.group === 'image'))
const protocols = computed(() => presets.value.protocols.filter(p => p.group === 'image'))
const legacy = computed(() => props.groups.filter(g => !g.provider && !providers.value.some(p => p.id === g.key)))
function modelCount(id: string) {
  const count = props.groups.find(group => group.key === id)?.models.length ?? 0
  return count === 1 ? tt('1 model') : tt('{0} models', [count])
}

const selected = ref<string>()
const endpoint = ref<{ provider?: LocalProvider }>()

async function changed() {
  await refresh()
  emit('changed')
}
</script>

<template>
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
  <SettingsProviderGroup
    v-else
    group="image"
    :extra-label="local ? tt('Local Image Model') : undefined"
    :error="error"
    :providers="providers"
    :presets="presets.presets.filter(p => p.group === 'image')"
    :can-manage-global="list.canManageGlobal"
    :custom-description="tt('Connect an image API with your own URL and key.')"
    :refresh="changed"
    @error="error = $event"
    @close="emit('close')"
  >
    <template
      v-if="local"
      #extra="{ close }"
    >
      <SettingsProviderEntry
        icon="server"
        :name="tt('Local Image Model')"
        @click="close(); endpoint = {}"
      />
    </template>
    <template #count="{ id }">
      · {{ modelCount(id) }}
    </template>
    <template #card="{ provider, preset, close }">
      <SettingsModelsCard
        :provider="provider"
        :preset="preset"
        :protocols="protocols"
        :can-manage-global="list.canManageGlobal"
        @changed="changed"
        @error="error = $event"
        @close="close"
      >
        <template
          v-for="group in groups.filter(g => g.key === provider.id)"
          :key="group.key"
        >
          <slot :group="group" />
        </template>
      </SettingsModelsCard>
    </template>
    <template #custom="{ busy, create, cancel }">
      <SettingsModelsCustom
        group="image"
        :protocols="protocols"
        :can-manage-global="list.canManageGlobal"
        :busy="busy"
        @create="create"
        @cancel="cancel"
      />
    </template>
    <template
      v-if="legacy.length || local?.length"
      #rows
    >
      <SettingsProviderTile
        v-for="item in local"
        :key="item.id"
        :name="item.name"
        icon="server"
        @click="endpoint = { provider: item }"
      >
        {{ tt('This device') }} · {{ item.baseUrl }}
      </SettingsProviderTile>
      <div
        v-for="group in legacy"
        :key="group.key"
      >
        <SettingsProviderEntry
          :name="group.name"
          icon="box"
          @click="selected = group.key"
        />
        <SettingsAddDialog
          v-if="selected === group.key"
          :title="group.name"
          @close="selected = undefined; emit('close')"
        >
          <slot :group="group" />
        </SettingsAddDialog>
      </div>
    </template>
  </SettingsProviderGroup>
  <SettingsImagesEndpoint
    v-if="endpoint"
    :provider="endpoint.provider"
    @close="endpoint = undefined"
    @saved="emit('connected', $event); endpoint = undefined"
    @removed="emit('disconnected', $event); endpoint = undefined"
  />
</template>
