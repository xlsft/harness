import { computed, ref, toRef, watch } from 'vue'
import { createSettings } from '~/lib/settings'
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'
import type { UiSelectOption } from '~~/modules/ui/types'

/**
 * @param serverOnly Whether this host exposes only server-backed settings.
 * @returns The accessible route, grouped search results and full mobile menu for the current connection.
 */
export function useSettingsNavigation(serverOnly: () => boolean | undefined) {
  const version = toRef(useConnectionStore(), 'version')
  const preferences = usePreferencesStore()
  const access = useAccess()
  const modal = useSettingsModal()
  const catalog = createSettings()
  type Section = ReturnType<typeof catalog.allowed>[number]
  type Group = { name: Section['group'], items: Section[] }

  const query = ref<string>('')
  const managed = ref<ManagedPolicyView>()

  const allowed = computed<Section[]>(() => catalog.allowed({
    serverOnly: serverOnly(),
    managed: managed.value?.active,
    can: access.can
  }))
  const section = computed<Section['key']>(() => catalog.resolveSection(allowed.value, modal.section.value, serverOnly()))
  const options = computed<UiSelectOption[]>(() => allowed.value.map(({ key, label, keywords }) => ({
    value: key, label, keywords
  })))
  const groups = computed<Group[]>(() => {
    const results: Group[] = []
    for (const item of catalog.search(allowed.value, query.value)) {
      const previous = results.at(-1)
      if (previous?.name === item.group) previous.items.push(item)
      else results.push({ name: item.group, items: [item] })
    }
    return results
  })

  watch([version, serverOnly], async ([current, web], _, onCleanup) => {
    managed.value = undefined
    if (!current) return
    let active = true
    onCleanup(() => {
      active = false
    })
    await access.load(true)
    if (!active || web || version.value !== current) return
    try {
      const summary = await preferences.read()
      if (active && version.value === current) managed.value = summary.managedPolicy
    } catch {
      // The client still enforces its policy when the settings summary is unavailable.
    }
  }, { immediate: true })

  return { query, groups, options, section, select: modal.setSection, managed, version }
}
