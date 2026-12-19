<script setup lang="ts">
import { watch } from 'vue'
import { useConnectionStore } from '~/stores/connection.store'
import { errorText } from '~/lib/error'
import { storeToRefs } from 'pinia'
import { useExtensionFolder } from '~/composables/extensions/useExtensionFolder'
import { useExtensionCatalog } from '~/composables/extensions/useExtensionCatalog'
import type { AddMode, ConnectorOption, DetailTarget, DiscoverItem, ExtensionConnector, ExtensionMarketplace, ExtensionPluginVM, ExtensionSkill, ExtensionType, ExtensionView } from '~/lib/extensions/types'
import { parseType, parseView, resolveInstallNotice } from '~/lib/extensions/view'

const route = useRoute()
const router = useRouter()
const store = useExtensionsStore()
const settingsModal = useSettingsModal()

const managing = ref<ExtensionType>()
const type = computed<ExtensionType>(() => managing.value ?? parseType(route.query.type))
const view = computed<ExtensionView>(() => managing.value ? 'yours' : parseView(route.query.view))
const selected = computed<ExtensionType | 'all' | 'added'>(() => {
  if (parseView(route.query.view) === 'added') return 'added'
  return route.query.type ? parseType(route.query.type) : 'all'
})
const scoped = computed(() => selected.value !== 'all' && selected.value !== 'added')
const managementTitle = computed(() => managing.value === 'plugins' ? tt('Manage kits') : managing.value === 'skills' ? tt('Manage skills') : tt('Manage apps'))
const info = ref<'sources' | 'help'>()
function select(value: ExtensionType | 'all' | 'added') {
  const query = { ...route.query }
  delete query.type
  if (value !== 'all' && value !== 'added') query.type = value
  query.view = value === 'added' ? 'added' : 'catalog'
  void router.replace({ query })
}
const detail = ref<DetailTarget | null>(null)
const addMode = ref<AddMode | null>(null)
const addOption = ref<ConnectorOption | null>(null)
const { cwd, openFolder } = useExtensionFolder(store.cwd, () => {
  addMode.value = 'folder'
})

const connection = useConnectionStore()
watch(() => connection.version, () => {
  cwd.value = ''
  detail.value = null
  addMode.value = null
  addOption.value = null
  info.value = undefined
  managing.value = undefined
}, { flush: 'sync' })

const { skills, plugins, connectors } = storeToRefs(store)
const {
  query, sort, filter, filters, setFilter, sortOptions, skillGroups, pluginGroups, connectorRows, shownMarketplaces,
  folders, loading, error, note, capture, load, quietly
} = useExtensionCatalog(type, view, cwd, scoped)

const count = computed<number>(() => (connectors.value?.connectors.length ?? 0)
  + (plugins.value?.groups.reduce((n, group) => n + group.plugins.length, 0) ?? 0)
  + (skills.value?.groups.reduce((n, group) => n + group.skills.length, 0) ?? 0)
  + (skills.value?.waiting.length ?? 0))

function trustFolder() {
  return quietly(() => store.setWorkspaceTrust({ path: cwd.value, trusted: true }), 'This folder is trusted now.')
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
  const current = capture()
  await quietly(async () => {
    const row = await store.installListing(it, cwd.value)
    if (current()) openPluginRow(row)
    return resolveInstallNotice(row.plugin.id)
  })
}

async function openPlugin(id: string) {
  const current = capture()
  try {
    const found = await store.findPlugin(id, cwd.value)
    if (found && current()) openPluginRow(found)
  } catch (e) {
    if (current()) error.value = errorText(e)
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
  afterChange()
}
</script>

<template>
  <PageShell :title="tt('Extensions')">
    <template #actions>
      <PageRowMenu
        :items="addItems"
        :label="tt('Add custom')"
        align="end"
      >
        <UiButton
          size="md"
          :aria-label="tt('Add custom')"
        >
          <UiIcon
            name="plus"
            :size="14"
          />
          {{ tt('Add custom') }}
        </UiButton>
      </PageRowMenu>
    </template>
    <ExtensionsToolbar
      v-if="!managing"
      v-model:query="query"
      v-model:sort="sort"
      :scoped="scoped"
      :type="type"
      :view="view"
      :filters="filters"
      :filter-values="filter"
      :sort-options="sortOptions"
      :selected="selected"
      :count="count"
      @select="select"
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

      <ExtensionsCatalog
        :sort="sort"
        :hide-installed="!!(filter.hideInstalled || filter.category || filter.section || filter.source)"
        :selected="selected"
        :skills="skillGroups"
        :plugins="pluginGroups"
        :connectors="connectorRows"
        :loading="loading"
        :query="query"
        @open="detail = $event"
        @add="addFromDiscover"
        @manage="managing = $event"
        @refresh="load({ refresh: true })"
      />
      <UiModal
        v-if="managing"
        open
        appear
        :label="managementTitle"
        class="max-h-[85dvh] w-[min(760px,100%)] overflow-hidden"
        data-settings-controls
        @dismiss="managing = undefined"
      >
        <header class="flex shrink-0 items-center gap-2 border-b border-line px-5 py-3">
          <h2 class="m-0 min-w-0 flex-1 wrap-anywhere text-sm font-semibold text-strong">
            {{ managementTitle }}
          </h2>
          <UiIconButton
            icon="close"
            :label="tt('Close')"
            @click="managing = undefined"
          />
        </header>
        <div class="min-h-0 overflow-y-auto overscroll-contain p-5 flex flex-col gap-4">
          <ExtensionsToolbar
            v-model:query="query"
            v-model:sort="sort"
            :type="type"
            :view="view"
            :filters="filters"
            :filter-values="filter"
            :sort-options="sortOptions"
            :selected="selected"
            :count="count"
            @filter="setFilter"
          />

          <UiNotice
            v-if="error"
            variant="error"
          >
            {{ error }}
          </UiNotice>
          <UiNotice v-if="note">
            {{ note }}
          </UiNotice>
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
        </div>
      </UiModal>
      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <button
          type="button"
          class="cursor-pointer hover:text-strong"
          @click="info = 'sources'"
        >
          {{ tt('Sources') }}
        </button>
        <button
          type="button"
          class="cursor-pointer hover:text-strong"
          @click="info = 'help'"
        >
          {{ tt('How it works') }}
        </button>
      </div>
      <ExtensionsInfo
        v-if="info"
        :mode="info"
        @close="info = undefined"
        @markets="info = undefined; managing = 'plugins'"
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
