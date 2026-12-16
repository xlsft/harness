import { computed, ref, type Ref } from 'vue'
import { errorText } from '~/lib/error'
import { fileKind } from '~/lib/files/tree'
import type { FileContent } from '~/lib/files/types'
import { useFilesStore } from '~/stores/files.store'

/** Tab layout and source preferences retained when the session pane is hidden. */
export interface FileTabState {
  tabs: { path: string, pinned: boolean }[]
  selected: string
  source: Record<string, boolean>
}

/**
 * Manage pinned files and one replaceable preview, each with its own conditional read.
 * @param view Layout of the active session.
 * @param reader Session ID permitted to read local files, absent while offline or remote.
 * @returns Tab commands, selected preview state and cache controls for the owning workspace.
 */
export function useFileTabs(view: Readonly<Ref<FileTabState>>, reader: () => string | undefined) {
  const files = useFilesStore()
  const contents = ref<Record<string, FileContent>>({})
  const readErrors = ref<Record<string, string>>({})
  const reading = ref<Record<string, boolean>>({})
  const requests = new Map<string, symbol>()

  const selectedContent = computed<FileContent | null>(() => contents.value[view.value.selected] ?? null)
  const source = computed<boolean>({
    get: () => !!view.value.source[view.value.selected],
    set: (value) => {
      view.value.source[view.value.selected] = value
    }
  })
  const canToggleSource = computed<boolean>(() => {
    if (!selectedContent.value || selectedContent.value.binary) return false
    const kind = fileKind(view.value.selected)
    return kind === 'md' || kind === 'svg'
  })

  async function readSelected(force = false) {
    const id = reader()
    const path = view.value.selected
    if (!id || !path || (!force && requests.has(path))) return
    const token = Symbol(path)
    requests.set(path, token)
    reading.value[path] = true
    try {
      const result = await files.read(id, path, { ifNoneMatch: contents.value[path]?.etag })
      if (requests.get(path) !== token) return
      if (!result.notModified) contents.value[path] = result
      Reflect.deleteProperty(readErrors.value, path)
    } catch (cause) {
      if (requests.get(path) === token) readErrors.value[path] = errorText(cause)
    } finally {
      if (requests.get(path) === token) {
        requests.delete(path)
        Reflect.deleteProperty(reading.value, path)
      }
    }
  }

  function invalidate() {
    requests.clear()
    contents.value = {}
    reading.value = {}
    readErrors.value = {}
  }

  function release(path: string) {
    requests.delete(path)
    Reflect.deleteProperty(reading.value, path)
    Reflect.deleteProperty(readErrors.value, path)
    Reflect.deleteProperty(contents.value, path)
  }

  function selectTab(path: string) {
    view.value.selected = path
    void readSelected()
  }

  function pinTab(path: string) {
    const tab = view.value.tabs.find(item => item.path === path)
    if (tab) tab.pinned = true
  }

  function openFile(path: string, pin = false) {
    const { tabs } = view.value
    const existing = tabs.find(item => item.path === path)
    if (existing) existing.pinned ||= pin
    else {
      const preview = !pin && tabs.find(item => !item.pinned)
      if (preview) {
        release(preview.path)
        preview.path = path
      } else tabs.push({ path, pinned: pin })
    }
    selectTab(path)
  }

  function closeTab(path: string) {
    const { tabs, selected } = view.value
    const index = tabs.findIndex(item => item.path === path)
    if (index < 0) return
    tabs.splice(index, 1)
    release(path)
    if (selected === path) selectTab((tabs[index] ?? tabs[index - 1])?.path ?? '')
  }

  return {
    invalidate, readSelected,
    controls: { reading, readErrors, selectedContent, source, canToggleSource, openFile, pinTab, selectTab, closeTab }
  }
}
