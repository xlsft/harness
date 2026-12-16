import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import { errorText } from '~/lib/error'
import type { DetailTarget, GetExternalSkillResponse, GetSkillDetailResponse } from '~/lib/extensions/types'
import { McpServerState, type InspectMcpServerResponse } from '~/lib/mcp/types'
import type { PluginContentsVM } from '~/lib/plugins/types'
import { useConnectionStore } from '~/stores/connection.store'
import { useExtensionsStore } from '~/stores/extensions.store'
import { useExtensionFacts } from './useExtensionFacts'

/**
 * Scope the inspection and editor state to the current catalog selection.
 * @param target Item displayed by this sheet.
 * @param cwd Working folder for local skills and connectors.
 * @param changed Refresh the catalog after any successful mutation.
 * @returns Inspection state and a command runner scoped to the displayed selection.
 */
export function useExtensionDetail(target: () => DetailTarget, cwd: () => string, changed?: () => void) {
  const store = useExtensionsStore()
  const connection = useConnectionStore()
  const detail = ref<{
    skill?: GetSkillDetailResponse
    external?: GetExternalSkillResponse
    inspection?: InspectMcpServerResponse
    inspecting?: boolean
    enabled?: boolean
    approved?: boolean
    editing?: boolean
    error?: string
  }>({})

  const pending = shallowRef<typeof detail.value>()
  const busy = computed<boolean>(() => !!pending.value)
  const note = ref<string>('')
  const isCurrent = () => pending.value === detail.value
  onScopeDispose(() => {
    pending.value = undefined
  })

  async function run(action: () => Promise<unknown>, done = '') {
    if (busy.value) return
    const current = detail.value
    pending.value = current
    note.value = ''
    try {
      await action()
      current.error = undefined
      if (done && isCurrent()) note.value = done
      changed?.()
    } catch (cause) {
      current.error = errorText(cause)
    } finally {
      pending.value = undefined
    }
  }

  const facts = useExtensionFacts(target, () => detail.value.external ?? null)
  const discoverContents = computed<PluginContentsVM | undefined>(() => {
    const selected = target()
    if (selected.kind === 'discover') return store.resolveListingContents(selected.item)
  })

  watch([target, cwd, () => connection.version], async ([selected, folder], _, cleanup) => {
    detail.value = selected.kind === 'skill'
      ? { enabled: selected.row.command?.enabled, approved: selected.row.external?.approved }
      : {}
    if (!store.connected) return
    let active = true
    cleanup(() => {
      active = false
    })

    try {
      if (selected.kind === 'skill' && selected.row.command) {
        const { name, path } = selected.row.command
        const skill = await store.getSkillDetail({ name, path, cwd: folder })
        if (active) detail.value.skill = skill
        return
      }
      if (selected.kind === 'discover' && selected.item.externalId) {
        const external = await store.getExternalSkill({ id: selected.item.externalId })
        if (active) detail.value.external = external
        return
      }
      if (selected.kind !== 'connector') return
      const entry = selected.row.entry
      if (!entry?.server?.id || entry.state !== McpServerState.READY) return
      detail.value.inspecting = true
      const inspection = await store.inspectMcpServer({ serverId: entry.server.id, folder })
      if (active) detail.value.inspection = inspection
    } catch (cause) {
      if (active) detail.value.error = errorText(cause)
    } finally {
      if (active) detail.value.inspecting = undefined
    }
  }, { immediate: true })

  return { detail, facts, discoverContents, run, busy, note, isCurrent }
}
