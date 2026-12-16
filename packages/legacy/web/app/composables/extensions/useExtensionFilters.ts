import { computed, reactive, ref, watch, type Ref } from 'vue'
import { ExtensionKind, type DiscoverQuery, type ExtensionType, type ExtensionView, type FilterMenu } from '~/lib/extensions/types'
import { narrowConnectors, narrowPlugins, narrowSkills } from '~/lib/extensions/view'
import { useExtensionsStore } from '~/stores/extensions.store'
import { tt } from '~~/modules/locales/runtime'

const EXTENSION_KINDS: Record<ExtensionType, ExtensionKind> = {
  skills: ExtensionKind.SKILL, connectors: ExtensionKind.CONNECTOR, plugins: ExtensionKind.PLUGIN
}

function createFilters() {
  return { source: '', state: '', manager: '', connectorType: '', status: '', category: '', hideInstalled: '', section: '' }
}

/**
 * @param type Current extension tab.
 * @param view Installed catalog or remote discovery.
 * @param scoped Whether the catalog has a selected kind.
 * @returns Toolbar choices, locally filtered rows and the client filters for Discover.
 */
export function useExtensionFilters(type: Ref<ExtensionType>, view: Ref<ExtensionView>, scoped?: Ref<boolean>) {
  const store = useExtensionsStore()
  const query = ref<string>('')
  const sort = ref<string>('')
  const filter = reactive(createFilters())

  const filtered = computed(() => view.value === 'catalog' && scoped?.value)
  watch([type, view, filtered], ([, next], [, old]) => {
    Object.assign(filter, createFilters())
    sort.value = ''
    if (old !== 'catalog' && next !== 'catalog' && old !== 'added' && next !== 'added') query.value = ''
  })

  function setFilter(key: string, value: string) {
    if (Object.hasOwn(filter, key)) filter[key as keyof typeof filter] = value
  }

  const discoverOptions = computed<DiscoverQuery | undefined>(() => {
    if (view.value !== 'discover' && !filtered.value) return
    const { category, section, source, connectorType, hideInstalled } = filter
    return { kind: EXTENSION_KINDS[type.value], category, section, source, connectorType, hideInstalled: hideInstalled === 'yes', sort: sort.value === 'listed' ? '' : sort.value }
  })

  const allSkills = computed(() => {
    const catalog = store.skills
    if (!catalog?.waiting.length) return catalog?.groups ?? []
    // Skills awaiting device approval belong with the other skills from the same source.
    const groups = [...catalog.groups]
    const external = groups.findIndex(group => group.key === 'external')
    if (external >= 0) {
      const group = groups[external]!
      groups[external] = { ...group, skills: [...catalog.waiting, ...group.skills] }
    } else {
      const next = groups.findIndex(group => group.key !== 'project' && group.key !== 'personal')
      groups.splice(next < 0 ? groups.length : next, 0, {
        $typeName: 'harness.agent.v1.ExtensionSkillGroup', key: 'external', title: 'skills.sh', skills: catalog.waiting
      })
    }
    return groups
  })
  const groupFilters = computed(() => ({ query: query.value, source: filter.source, state: filter.state, sort: sort.value }))
  const skillGroups = computed(() => narrowSkills(allSkills.value, groupFilters.value))
  const pluginGroups = computed(() => narrowPlugins(store.plugins?.groups ?? [], groupFilters.value))
  const connectorRows = computed(() => narrowConnectors(store.connectors?.connectors ?? [], {
    query: query.value, manager: filter.manager, type: filter.connectorType, status: filter.status
  }))
  const shownMarketplaces = computed(() => {
    if (filter.source || filter.state) return []
    const q = query.value.toLowerCase()
    return (store.plugins?.marketplaces ?? []).filter(m => !q || `${m.name} ${m.source} ${m.description}`.toLowerCase().includes(q))
  })

  const connectorType: FilterMenu = {
    key: 'connectorType', title: tt('Type'),
    options: [{ value: '', label: tt('Any type') }, { value: 'local', label: tt('Local') }, { value: 'remote', label: tt('Remote') }]
  }
  const filters = computed<FilterMenu[]>(() => {
    const source: FilterMenu = { key: 'source', title: tt('Source'), options: [{ value: '', label: tt('Any source') }] }
    if (view.value === 'discover' || filtered.value) {
      const out: FilterMenu[] = []
      const data = filtered.value ? store.listings[type.value] : store.discover
      if (data?.categories.length || filter.category) {
        out.push({ key: 'category', title: tt('Categories'), options: [{ value: '', label: tt('All') }, ...(data?.categories ?? []).map(c => ({ value: c.name, label: c.name }))] })
      }
      if (data?.sources.length || filter.source) {
        source.options.push(...(data?.sources ?? []).map(value => ({ value, label: value })))
        out.push(source)
      }
      if (type.value === 'connectors') out.push(connectorType)
      out.push({ key: 'hideInstalled', title: tt('Added'), options: [{ value: '', label: tt('Show all') }, { value: 'yes', label: tt('Hide what I have') }] })
      return out
    }
    if (type.value === 'connectors') {
      return [
        {
          key: 'manager', title: tt('Managed by'),
          options: [
            { value: '', label: tt('Anyone') }, { value: 'Device', label: tt('This device') },
            { value: 'Account', label: tt('My account') }, { value: 'Admin', label: tt('Admin') },
            { value: 'Repository', label: tt('Repository') }, { value: 'Plugin', label: tt('A plugin') }
          ]
        },
        connectorType,
        {
          key: 'status', title: tt('Status'),
          options: [{ value: '', label: tt('Any status') }, { value: 'connected', label: tt('Connected') }, { value: 'attention', label: tt('Needs attention') }]
        }
      ]
    }
    const groups = type.value === 'skills' ? allSkills.value : store.plugins?.groups ?? []
    source.options.push(...groups.map(group => ({ value: group.key, label: group.title })))
    return [
      source,
      {
        key: 'state', title: tt('State'),
        options: [
          { value: '', label: tt('Any state') }, { value: 'on', label: tt('On') },
          { value: 'off', label: tt('Off') }, { value: 'attention', label: tt('Needs attention') }
        ]
      }
    ]
  })
  const sortOptions = computed(() => {
    if (view.value === 'catalog' || view.value === 'added') {
      const options = [{ value: '', label: tt('Popularity') }, { value: 'name', label: tt('Name') }, { value: 'listed', label: tt('As listed') }]
      if (filtered.value && type.value === 'connectors') options.push({ value: 'updated', label: tt('Recently updated') })
      return options
    }
    const options = [{ value: '', label: tt('As listed') }, { value: 'name', label: tt('Name') }]
    if (view.value === 'discover') {
      if (type.value === 'connectors') options.push({ value: 'updated', label: tt('Recently updated') })
    } else {
      if (type.value === 'connectors') return []
      options.push({ value: 'recent', label: tt('Recently added') })
    }
    return options
  })

  return { query, sort, filter, filters, setFilter, sortOptions, discoverOptions, skillGroups, pluginGroups, connectorRows, shownMarketplaces }
}
