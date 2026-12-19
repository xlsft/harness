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
  <section
    v-if="choice && (enabled || (shared && choice.canSetDefault))"
    class="flex flex-col px-5 py-4"
  >
    <div class="mb-3">
      <h3 class="text-sm font-semibold text-strong">
        {{ provider.group === 'classifier' ? tt('Auto mode checks') : tt('Web search') }}
      </h3>
      <p class="set-desc mt-1">
        {{ provider.group === 'classifier' ? tt('Choose whose commands this provider reviews.') : tt('Your own search preference takes priority over the server default.') }}
      </p>
    </div>
    <SettingsScope
      v-slot="{ server }"
      :label="provider.name"
      :editable="shared && choice.canSetDefault"
      :server-only="!enabled"
    >
      <UiSettingsRow
        v-if="!server"
        :label="tt('Use for my sessions')"
        :description="choice.status ? tt('This provider is currently {0}.', [choice.status]) : tt('Overrides the server default for your account.')"
      >
        <UiToggle
          :model-value="choice.mine"
          :label="tt('Use {0} for me', [provider.name])"
          @update:model-value="choice.toggleMine"
        />
      </UiSettingsRow>
      <UiSettingsRow
        v-else
        :label="tt('Server default')"
        :description="tt('Use as the default for everyone without a personal choice.')"
      >
        <UiToggle
          :model-value="choice.isDefault"
          :disabled="choice.locked"
          :label="tt('Use {0} by default for everyone', [provider.name])"
          @update:model-value="choice.toggleDefault"
        />
      </UiSettingsRow>
    </SettingsScope>
  </section>
</template>
