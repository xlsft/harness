import { useWebExtensionsStore } from '~/stores/webExtensions.store'
import { computed, ref, watch } from 'vue'
import { useConnectorChanges } from './useConnectorChanges'
import { draftOf, emptyDraft, McpServerSource, secretChangesOf, serverFrom, serverOf, sourcesFor, TRANSPORT_LABELS, type McpDraft, type McpServerEntry } from '~/lib/mcp/types'
import type { ConnectorOption } from '~/lib/extensions/types'

/**
 * Create an editable copy of an installed connector or discovery suggestion.
 * @param props Editor selection and organization access.
 * @param saved Close the form after an acknowledged write.
 * @returns The draft, destination options, stored secret names and submission state.
 */
export function useConnectorForm(props: { serverOnly?: boolean, entry: McpServerEntry | null, canManageOrg: boolean, initial?: ConnectorOption | null }, saved: () => void) {
  const store = useExtensionsStore()
  const hosted = props.serverOnly ? useWebExtensionsStore() : undefined

  function firstDraft(): McpDraft {
    if (props.entry?.server) return draftOf(props.entry.server)
    const offered = props.initial?.server
    if (!offered) return hosted ? { ...emptyDraft(), transport: 'http' } : emptyDraft()
    // Discover says what it needs; the values are the user's to fill in.
    const needed = (props.initial?.required ?? []).filter(r => r.secret).map(r => `${r.name}=`).join('\n')
    return { ...draftOf(serverFrom(offered)), secrets: needed }
  }
  const draft = ref<McpDraft>(firstDraft())
  const source = ref<McpServerSource>(props.initial?.suggestedSource || McpServerSource.DEVICE)
  const error = ref<string>()
  const { change, pending } = useConnectorChanges(() => [props.entry, props.initial], saved, (message) => {
    error.value = message
  })
  watch([() => props.entry, () => props.initial], () => {
    draft.value = firstDraft()
    source.value = props.initial?.suggestedSource || McpServerSource.DEVICE
    error.value = undefined
  })

  const editing = computed(() => !!props.entry)
  const local = computed(() => (props.entry ? props.entry.source === McpServerSource.DEVICE : source.value === McpServerSource.DEVICE))
  const transports = computed(() => Object.entries(TRANSPORT_LABELS).map(([value, label]) => ({ value, label })))
  const sources = computed(() => sourcesFor(draft.value.transport, props.canManageOrg).filter(item => !hosted || item.value === McpServerSource.ACCOUNT))
  const sourceOptions = computed(() => sources.value.map(o => ({ value: String(o.value), label: o.label })))
  const sourceValue = computed({ get: () => String(source.value), set: (v: string) => (source.value = Number(v) as McpServerSource) })
  // The destination must be one this transport can have.
  watch([sources, source], () => {
    if (!sources.value.some(o => o.value === source.value)) source.value = sources.value[0]!.value
  }, { immediate: true, flush: 'sync' })

  const stored = computed(() => props.entry?.server?.secrets ?? [])
  function toggleRemoval(name: string) {
    const list = draft.value.removeSecrets
    draft.value.removeSecrets = list.includes(name) ? list.filter(n => n !== name) : [...list, name]
  }

  function submit() {
    return change(async () => {
      error.value = undefined
      const secrets = secretChangesOf(draft.value)
      const base = props.entry?.server
      const next = serverOf(draft.value, base)
      if (hosted) await hosted.connect(next, secrets, base)
      else if (base) await store.saveServer(base, next, secrets)
      else await store.createServer(source.value, next, secrets)
    })
  }

  return { draft, editing, local, transports, sourceOptions, sourceValue, stored, toggleRemoval, submit, pending, error }
}
