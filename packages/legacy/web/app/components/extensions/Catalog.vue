<script setup lang="ts">
import { resolveTileName } from '~/lib/extensions/view'
import { ExtensionKind } from '~/lib/extensions/types'
import type { DetailTarget, DiscoverItem, ExtensionConnector, ExtensionPluginGroupVM, ExtensionSkillGroup, ExtensionType } from '~/lib/extensions/types'

const props = defineProps<{
  serverItems?: DiscoverItem[]
  selected: ExtensionType | 'all' | 'added'
  skills: ExtensionSkillGroup[]
  plugins: ExtensionPluginGroupVM[]
  connectors: ExtensionConnector[]
  loading: boolean
  query: string
  hideInstalled: boolean
  sort: string
}>()
const emit = defineEmits<{ open: [DetailTarget], add: [DiscoverItem], manage: [ExtensionType], refresh: [] }>()
const store = useExtensionsStore()
const kinds = ['connectors', 'skills', 'plugins'] as const
const names = { connectors: tt('Apps'), skills: tt('Skills'), plugins: tt('Kits') }
const pageSize = 12
const limit = ref<number>(pageSize)
watch([() => props.query, () => props.selected, () => props.hideInstalled, () => props.sort], () => {
  limit.value = pageSize
})
const nextPage = computed(() => props.serverItems ? undefined : store.listings.connectors?.sections.find(section => section.nextCursor))
const state = reactive({ loading: false, failed: false })
watch(nextPage, () => {
  state.loading = false
  state.failed = false
})
async function loadNext() {
  if (rows.value.length > limit.value) {
    limit.value += pageSize
    return
  }
  const page = nextPage.value
  if (!page || state.loading) return
  state.loading = true
  try {
    await store.loadMore(page.nextCursor, page.key)
  } catch {
    if (page === nextPage.value) state.failed = true
  } finally {
    if (page === nextPage.value) state.loading = false
  }
}
const messages = computed(() => [...new Set([
  ...store.problems, store.listings.connectors?.registryProblem, store.listings.skills?.externalProblem,
  store.connectors?.registryError, store.connectors?.projectError, store.skills?.policyNote,
  store.listings.skills?.externalBlockedByPolicy && tt('Your administrator turned external skill search off.'),
  store.plugins?.sourcesRestricted && tt('Your administrator allows plugins only from the sources they list.')
].filter(Boolean))])

type Tile = Exclude<DetailTarget, { kind: 'marketplace' }>

function resolveKey(target: Tile) {
  switch (target.kind) {
    case 'discover': return [target.item.kind, target.item.id].join(':')
    case 'skill': return JSON.stringify([target.row.command?.name, target.row.command?.path, target.row.folder, target.row.external?.id, target.row.pluginId])
    case 'connector': return 'app:' + target.row.id
    case 'plugin': return 'kit:' + target.row.plugin.id
  }
}

function resolveInstalls(target: Tile) {
  if (target.kind === 'discover') return target.item.installs
  if (target.kind === 'skill') return target.row.external?.installs ?? 0n
  return 0n
}

const rows = computed<Tile[]>(() => {
  if (props.serverItems) {
    const kind = { connectors: ExtensionKind.CONNECTOR, skills: ExtensionKind.SKILL, plugins: ExtensionKind.PLUGIN }
    const query = props.query.trim().toLowerCase()
    const matches = props.serverItems.filter(item => !(props.hideInstalled && item.installed) && (props.selected === 'all' || (props.selected === 'added' ? item.installed : item.kind === kind[props.selected]))
      && [item.name, item.description, item.publisher].join(' ').toLowerCase().includes(query))
      .map(item => ({ kind: 'discover', item } as const))
    if (props.sort === 'name') matches.sort((a, b) => a.item.name.localeCompare(b.item.name))
    return matches
  }
  const installed = {
    connectors: props.connectors.map(row => ({ kind: 'connector', row } as const)),
    skills: props.skills.flatMap(group => group.skills.map(row => ({ kind: 'skill', row } as const))),
    plugins: props.plugins.flatMap(group => group.plugins.map(row => ({ kind: 'plugin', row } as const)))
  }
  const lists = kinds.flatMap((type) => {
    if (props.selected !== 'all' && props.selected !== 'added' && props.selected !== type) return []
    const data = store.listings[type]
    const items = new Map<string, DiscoverItem>()
    for (const section of data?.sections ?? []) {
      for (const item of section.items) items.set(item.id, item)
    }
    const available = [...items.values()].filter(item => !item.installed).map(item => ({ kind: 'discover', item } as const))
    const local = props.hideInstalled ? [] : installed[type]
    if (type !== 'skills' || props.query.trim() || props.hideInstalled) return [available, local]
    return [available.filter(row => !!row.item.externalId), available.filter(row => !row.item.externalId), local]
  })
  // Interleave kinds so a large registry never pushes every skill below the fold.
  const result: Tile[] = []
  for (let index = 0; lists.some(list => index < list.length); index++) {
    for (const list of lists) {
      const target = list[index]
      if (target) result.push(target)
    }
  }
  if (!props.sort) result.sort((a, b) => Number(resolveInstalls(b) - resolveInstalls(a)))
  if (props.sort === 'name') result.sort((a, b) => resolveTileName(a).localeCompare(resolveTileName(b)))
  return result
})
</script>

<template>
  <div class="flex flex-col gap-3">
    <UiNotice
      v-for="message in messages"
      :key="String(message)"
      variant="warning"
    >
      {{ message }}
    </UiNotice>
    <div
      v-if="store.problems.length || store.listings.connectors?.registryProblem || store.listings.skills?.externalProblem"
      class="flex"
    >
      <UiButton
        size="sm"
        @click="emit('refresh')"
      >
        {{ tt('Try again') }}
      </UiButton>
    </div>
    <div
      v-if="!serverItems && selected === 'added'"
      class="flex flex-wrap items-center gap-2 text-xs text-muted"
    >
      {{ tt('Manage by type') }}
      <UiButton
        v-for="kind in kinds"
        :key="kind"
        size="sm"
        :aria-label="kind === 'connectors' ? tt('Manage apps') : kind === 'skills' ? tt('Manage skills') : tt('Manage kits')"
        @click="emit('manage', kind)"
      >
        {{ names[kind] }}
      </UiButton>
    </div>
    <div
      v-if="rows.length"
      class="grid grid-cols-2 gap-2.5 max-md:grid-cols-1"
      data-catalog
    >
      <ExtensionsTile
        v-for="target in rows.slice(0, limit)"
        :key="resolveKey(target)"
        :target="target"
        :server-only="!!serverItems"
        @open="emit('open', target)"
        @add="emit('add', $event)"
      />
    </div>
    <UiLoader
      v-if="loading"
      variant="inline"
    />
    <div
      v-else-if="!rows.length"
      class="rounded-box bg-strong/5 px-4 py-5 text-center text-xs text-muted"
    >
      {{ query ? tt('Nothing matches.') : tt('No extensions here yet.') }}
    </div>
    <div class="flex flex-wrap justify-center gap-2">
      <UiButton
        v-if="rows.length > limit || (nextPage && (selected === 'all' || selected === 'connectors'))"
        :disabled="state.loading"
        size="sm"
        @click="loadNext"
      >
        <UiLoader
          v-if="state.loading"
          variant="inline"
        />
        <template v-else>
          {{ state.failed ? tt('Try again') : tt('Show more') }}
        </template>
      </UiButton>
    </div>
  </div>
</template>
