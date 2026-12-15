<script setup lang="ts">
import { errorText } from '~/lib/error'
// Extensions: type tabs, Yours or Discover, and a row of search, filter, sort and Add. The
// client joins and decides (ExtensionsService); this page keeps what is being looked at, in the URL so Back and links work, and sends
// intent. Plugins and connectors change through PluginsApi and McpApi, with their approvals.
import { storeToRefs } from 'pinia'
import { useExtensionFolder } from '~/composables/extensions/useExtensionFolder'
import { useExtensionFilters } from '~/composables/extensions/useExtensionFilters'
import type { AddMode, ConnectorOption, DetailTarget, DiscoverItem, ExtensionConnector, ExtensionMarketplace, ExtensionPluginVM, ExtensionSkill, ExtensionType, ExtensionView } from '~/lib/extensions/types'
import { parseType, parseView, resolveInstallNotice } from '~/lib/extensions/view'

const route = useRoute()
const router = useRouter()
const store = useExtensionsStore()
const settingsModal = useSettingsModal()

const type = computed<ExtensionType>(() => parseType(route.query.type))
const view = computed<ExtensionView>(() => parseView(route.query.view))
function go(next: { type?: ExtensionType, view?: ExtensionView }) {
  const { settings } = route.query
  void router.replace({ query: { type: next.type ?? type.value, view: next.view ?? view.value, ...(settings ? { settings } : {}) } })
}

const {
  query, sort, filter, filters, setFilter, sortOptions, discoverOptions,
  skillGroups, pluginGroups, connectorRows, shownMarketplaces
} = useExtensionFilters(type, view)
const error = ref('')
const note = ref('')
const loading = ref(false)
const detail = ref<DetailTarget | null>(null)
const addMode = ref<AddMode | null>(null)
const addOption = ref<ConnectorOption | null>(null)
const folders = ref<string[]>([])
const { cwd, openFolder } = useExtensionFolder(store.cwd, () => {
  addMode.value = 'folder'
})

const { skills, plugins, connectors, discover } = storeToRefs(store)

let asked = 0
async function load(opts: { refresh?: boolean, quiet?: boolean } = {}) {
  if (!store.connected) return
  const n = ++asked
  if (!opts.quiet) loading.value = true
  try {
    const options = discoverOptions.value
    await store.load(type.value, cwd.value, options ? { ...options, query: query.value, refresh: opts.refresh } : undefined)
    if (n === asked) error.value = ''
  } catch (e) {
    if (n === asked) error.value = errorText(e)
  } finally {
    if (n === asked) loading.value = false
  }
}

watch([type, view], () => {
  void load()
})
watch(cwd, () => load())
watch([sort, () => filter.source, () => filter.connectorType, () => filter.hideInstalled, () => filter.category, () => filter.section], () => {
  if (view.value === 'discover') void load({ quiet: true })
})
// Search in Discover goes to the client, which asks its sources: not on every key.
let typing: ReturnType<typeof setTimeout> | undefined
watch(query, () => {
  clearTimeout(typing)
  if (view.value !== 'discover') return
  typing = setTimeout(() => load({ quiet: true }), 250)
})
onBeforeUnmount(() => {
  clearTimeout(typing)
  store.clear()
})

onMounted(async () => {
  await load()
  try {
    folders.value = await store.listFolders()
  } catch { /* the folder row still takes a path */ }
})

// Runs a change, says what came of it and reads the list again.
async function quietly(f: () => Promise<unknown>, done = '') {
  note.value = ''
  try {
    const said = await f()
    note.value = done || (typeof said === 'string' ? said : '')
    error.value = ''
  } catch (e) {
    await load({ quiet: true })
    error.value = errorText(e)
    return
  }
  await load({ quiet: true })
}

function trustFolder() {
  return quietly(() => store.setTrust(cwd.value, true), 'This folder is trusted now.')
}

// ---- what the page shows ----
const trusted = computed(() => {
  if (type.value === 'skills') return skills.value?.folderTrusted ?? false
  if (type.value === 'plugins') return plugins.value?.folderTrusted ?? false
  return connectors.value?.projectTrusted ?? false
})

const addItems = computed(() => [
  { label: tt('Create a skill…'), run: () => { addMode.value = 'skill' } },
  { label: tt('Install from a folder or URL…'), run: () => { addMode.value = 'install' } },
  { label: tt('Add a connector…'), run: () => addConnector(null) },
  { label: tt('Add a marketplace…'), run: () => { addMode.value = 'marketplace' } },
  null,
  { label: tt('Import from Claude Code…'), run: () => settingsModal.open('import') }
])
function addConnector(option: ConnectorOption | null) {
  addOption.value = option
  addMode.value = 'connector'
}

// ---- Discover ----
async function addFromDiscover(it: DiscoverItem) {
  if (it.options.length || it.externalId || it.problem) {
    detail.value = { kind: 'discover', item: it }
    return
  }
  await quietly(async () => {
    const row = await store.installListing(it, cwd.value)
    openPluginRow(row)
    return resolveInstallNotice(row.plugin.id)
  })
}

async function openPlugin(id: string) {
  const n = asked
  try {
    const found = await store.findPlugin(id, cwd.value)
    if (found && n === asked) openPluginRow(found)
  } catch (e) {
    if (n === asked) error.value = errorText(e)
  }
}

function openSkill(row: ExtensionSkill) {
  detail.value = { kind: 'skill', row }
}
function openConnector(row: ExtensionConnector) {
  detail.value = { kind: 'connector', row }
}
function openPluginRow(row: ExtensionPluginVM) {
  detail.value = { kind: 'plugin', row }
}
function openMarketplace(m: ExtensionMarketplace) {
  detail.value = { kind: 'marketplace', market: m }
}

function afterChange() {
  void load({ quiet: true })
}
function added(said: string) {
  addMode.value = null
  addOption.value = null
  note.value = said
  void load({ quiet: true })
}
</script>

<template>
  <PageShell :title="tt('Extensions')">
    <ExtensionsToolbar
      v-model:query="query"
      v-model:sort="sort"
      :type="type"
      :view="view"
      :filters="filters"
      :filter-values="filter"
      :sort-options="sortOptions"
      :add-items="addItems"
      @update:type="go({ type: $event })"
      @update:view="go({ view: $event })"
      @filter="setFilter"
    />

    <div class="flex flex-col gap-6">
      <UiNotice
        v-if="error"
        variant="error"
      >
        {{ error }}
      </UiNotice>
      <UiNotice
        v-if="note"
      >
        {{ note }}
      </UiNotice>

      <template v-if="view === 'yours'">
        <UiNotice
          v-if="type === 'skills' && skills?.policyNote"
          variant="warning"
        >
          {{ skills.policyNote }}
        </UiNotice>
        <UiNotice
          v-if="type === 'plugins' && plugins?.sourcesRestricted"
          variant="warning"
        >
          {{ tt('Your administrator allows plugins only from the sources they list.') }}
        </UiNotice>
        <UiNotice
          v-if="type === 'connectors' && connectors?.registryError"
          variant="warning"
        >
          {{ tt('Connectors from your account and your admin can\'t be listed: {0}', [connectors.registryError]) }}
        </UiNotice>
        <UiNotice
          v-if="type === 'connectors' && connectors?.projectError"
          variant="error"
        >
          {{ connectors.projectError }}
        </UiNotice>

        <ExtensionsProjectRow
          :cwd="cwd"
          :trusted="trusted"
          :what="type"
          :waiting="type === 'skills' && !!skills?.projectSkippedUntrusted"
          @open="openFolder"
          @trust="trustFolder"
          @close="cwd = ''"
        />

        <ExtensionsYoursSkills
          v-if="type === 'skills'"
          :groups="skillGroups"
          :cwd="cwd"
          :act="quietly"
          @open="openSkill"
          @open-plugin="openPlugin"
        />
        <ExtensionsYoursPlugins
          v-else-if="type === 'plugins'"
          :groups="pluginGroups"
          :marketplaces="shownMarketplaces"
          :suggested="plugins?.suggestedMarketplaces ?? {}"
          :cwd="cwd"
          :act="quietly"
          @open="openPluginRow"
          @open-marketplace="openMarketplace"
        />
        <ExtensionsConnectorTable
          v-else
          :rows="connectorRows"
          :cwd="cwd"
          :act="quietly"
          @open="openConnector"
          @add="addConnector(null)"
        />
        <UiLoader
          v-if="loading"
          variant="inline"
        />
      </template>

      <ExtensionsDiscover
        v-else
        :data="discover"
        :type="type"
        :category="filter.category"
        :section="filter.section"
        :loading="loading"
        :query="query"
        @add="addFromDiscover"
        @open="detail = { kind: 'discover', item: $event }"
        @category="filter.category = $event"
        @section="filter.section = $event"
        @refresh="load({ refresh: true })"
      />
    </div>

    <ExtensionsDetail
      v-if="detail"
      :target="detail"
      :cwd="cwd"
      :can-manage-org="connectors?.canManageOrg ?? false"
      @close="detail = null"
      @changed="afterChange"
      @open-plugin="openPlugin"
      @add-connector="(o: ConnectorOption) => { detail = null; addConnector(o) }"
      @target="detail = $event"
    />
    <ExtensionsAdd
      v-if="addMode"
      :mode="addMode"
      :cwd="cwd"
      :trusted="trusted"
      :folders="folders"
      :option="addOption"
      :can-manage-org="connectors?.canManageOrg ?? false"
      @close="addMode = null; addOption = null"
      @done="added"
      @folder="cwd = $event; addMode = null"
    />
  </PageShell>
</template>
