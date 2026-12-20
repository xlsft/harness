import { computed, ref, watch, type Ref } from 'vue'
import { addContext, type Item } from '~/lib/context'
import { tt } from '~~/modules/locales/runtime'

/**
 * @param source Workspace tabs in their native order.
 * @param close Close a single tab via the owning controller.
 * @param duplicate Optional operation supported by this workspace.
 * @returns Pinned-first tabs and context commands scoped to this pane.
 */
export function useTabMenu<T extends { value: string, label: string }>(
  source: Ref<T[]>, close: (id: string) => unknown, duplicate?: (entry: T) => unknown
) {
  const pinned = ref<Set<string>>(new Set())
  const tabs = computed<T[]>(() => source.value.map(tab => pinned.value.has(tab.value)
    ? { ...tab, label: '• ' + tab.label }
    : tab
  ).sort((a, b) => Number(pinned.value.has(b.value)) - Number(pinned.value.has(a.value))))
  watch(source, (entries) => {
    for (const id of pinned.value) {
      if (!entries.some(tab => tab.value === id)) pinned.value.delete(id)
    }
  })

  function context(entry: T, event: MouseEvent) {
    const id = entry.value
    const index = tabs.value.findIndex(tab => tab.value === id)
    if (index < 0) return
    const items: Item[] = [{
      label: pinned.value.has(id) ? tt('Unpin') : tt('Pin'), icon: 'pin',
      run() {
        if (pinned.value.has(id)) pinned.value.delete(id)
        else pinned.value.add(id)
      }
    }]
    if (duplicate) items.push({ label: tt('Duplicate tab'), icon: 'copy', run: () => duplicate(entry) })
    const others = tabs.value.filter(tab => tab.value !== id && !pinned.value.has(tab.value))
    const right = tabs.value.slice(index + 1).filter(tab => !pinned.value.has(tab.value))
    function group(label: string, targets: T[]) {
      if (!targets.length) return
      items.push({
        label, icon: 'close', danger: true,
        children: [{
          label: tt('Close {0} tabs', [targets.length]), icon: 'close', danger: true,
          async run() {
            for (const tab of targets) {
              if (source.value.some(current => current.value === tab.value) && !pinned.value.has(tab.value)) await close(tab.value)
            }
          }
        }]
      })
    }
    items.push({ label: tt('Close tab'), icon: 'close', divider: true, danger: true, run: () => close(id) })
    group(tt('Close other tabs'), others)
    group(tt('Close tabs to the right'), right)
    addContext(event, items)
  }
  return { tabs, context }
}
