<script setup lang="ts">
const props = defineProps<{ mode: 'sources' | 'help' }>()
const emit = defineEmits<{ close: [], markets: [] }>()
const store = useExtensionsStore()
const title = computed<string>(() => props.mode === 'sources' ? tt('Sources') : tt('How it works'))
const skills = computed(() => store.listings.skills ?? store.discover)
const registry = computed(() => store.listings.connectors)
const skillStatus = computed<string>(() => {
  if (skills.value?.externalBlockedByPolicy) return tt('Your administrator turned external skill search off.')
  if (skills.value?.externalProblem) return skills.value.externalProblem
  if (skills.value?.externalConfigured || skills.value?.sources.includes('skills.sh')) return tt('External skill search is available.')
  if (skills.value?.externalConfigured !== false) return tt('External skills appear here when your server provides skills.sh search.')
  return tt('For external skill search, set SKILLS_SH_TOKEN on the server to a Vercel OIDC token, or use VERCEL_OIDC_TOKEN on Vercel. Other sources work without it.')
})
const rows = computed(() => props.mode === 'sources'
  ? [
      [tt('Marketplaces'), store.plugins?.marketplaces.map(m => m.name).join(', ') || tt('Built-in and configured catalogs supply skills and kits.')],
      [tt('MCP registry'), registry.value?.registryProblem || (registry.value?.registryOff ? tt('Disabled') : tt('Search public MCP servers alongside the built-in apps.'))],
      ['skills.sh', skillStatus.value]
    ]
  : [
      [tt('Apps'), tt('Connect a service through an MCP connector. Review the server and choose where to use it before signing in.')],
      [tt('Skills'), tt('Teach the agent a task. Installing a marketplace skill also installs the kit that contains it.')],
      [tt('Kits'), tt('A kit is a plugin that bundles skills, tools or integrations. Review its contents before approving it on this device.')]
    ])
</script>

<template>
  <UiModal
    open
    appear
    :label="title"
    class="max-h-[85dvh] w-[min(500px,100%)] overflow-hidden bg-default"
    @dismiss="emit('close')"
  >
    <div class="flex shrink-0 items-center gap-2 border-b border-line px-5 py-3">
      <h2 class="m-0 min-w-0 flex-1 wrap-anywhere text-sm font-semibold text-strong">
        {{ title }}
      </h2>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        @click="emit('close')"
      />
    </div>
    <div class="min-h-0 overflow-y-auto overscroll-contain p-5 flex flex-col gap-2">
      <div
        v-for="[name, description] in rows"
        :key="name"
        class="rounded-box bg-strong/5 p-4"
      >
        <h3 class="m-0 text-sm font-medium text-strong">
          {{ name }}
        </h3>
        <p class="mt-1 mb-0 text-xs wrap-anywhere text-muted">
          {{ description }}
        </p>
      </div>
    </div>
    <div
      v-if="mode === 'sources'"
      class="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-line px-5 py-3"
    >
      <UiButton @click="emit('markets')">
        {{ tt('Manage marketplaces') }}
      </UiButton>
    </div>
  </UiModal>
</template>
