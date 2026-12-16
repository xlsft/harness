<script setup lang="ts">
import type { PresetView, ProviderView } from '~/lib/providers/types'

const props = defineProps<{ provider: ProviderView | PresetView }>()
const search = useSearchSettingsStore()
const classifier = useClassifierStore()

const enabled = computed<boolean>(() => 'enabled' in props.provider ? props.provider.enabled : !!props.provider.builtin)
const shared = computed<boolean>(() => 'scope' in props.provider ? props.provider.scope === 'global' : !!props.provider.builtin)

const choice = computed(() => {
  const { id, group } = props.provider
  if (group === 'classifier') {
    if (!shared.value || !classifier.my) return
    const { mine, defaultProviderId } = classifier.my
    const selected = mine.choice === 'provider' && mine.providerId === id
    return {
      isDefault: defaultProviderId === id,
      canSetDefault: !!classifier.settings,
      locked: false,
      mine: selected,
      status: classifier.effectiveProviderId === id ? tt('deciding for you') : undefined,
      toggleDefault: () => classifier.setDefault(defaultProviderId === id ? '' : id),
      toggleMine: () => classifier.setMine(selected ? { choice: 'default' } : { choice: 'provider', providerId: id })
    }
  }

  if (group !== 'search' || !search.settings) return
  const { defaultProviderId, myProviderId, editable } = search.settings
  const isDefault = defaultProviderId === id
  // Turning off an explicit default falls back to the built-in search service.
  const builtin = 'builtin' in props.provider && props.provider.builtin
  return {
    isDefault,
    canSetDefault: editable && (enabled.value || isDefault),
    locked: !!builtin && isDefault,
    mine: myProviderId === id,
    status: search.effectiveProviderId === id ? tt('searching for you') : undefined,
    toggleDefault: () => search.setDefault(isDefault ? '' : id),
    toggleMine: () => search.setMine(myProviderId === id ? '' : id)
  }
})
</script>

<template>
  <div
    v-if="choice"
    class="flex flex-wrap items-center gap-x-4 gap-y-1.5 pr-3 pb-2 pl-[52px] text-[11.5px] max-sm:pl-3"
  >
    <template v-if="shared">
      <SettingsCheckSwitch
        v-if="choice.canSetDefault"
        :checked="choice.isDefault"
        :disabled="choice.locked"
        :label="tt('Use {0} by default for everyone', [provider.name])"
        @toggle="choice.toggleDefault"
      >
        {{ tt('default for everyone') }}
      </SettingsCheckSwitch>
      <span
        v-else-if="choice.isDefault"
        class="text-muted"
      >{{ tt('default for everyone') }}</span>
    </template>
    <SettingsCheckSwitch
      v-if="enabled"
      :checked="choice.mine"
      :label="tt('Use {0} for me', [provider.name])"
      @toggle="choice.toggleMine"
    >
      {{ tt('use for me') }}
    </SettingsCheckSwitch>
    <span
      v-if="choice.status"
      class="text-ok"
    >{{ choice.status }}</span>
  </div>
</template>
