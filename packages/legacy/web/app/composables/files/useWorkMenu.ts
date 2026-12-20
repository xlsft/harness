import { useCopyText } from '~/composables/platform/useCopyText'
import { absolutePath } from '~/lib/files/tree'
import { diff } from '~/lib/files/diff'
import type { Item } from '~/lib/context'
import type { ToolItem } from '~/lib/session/types'
import type { PatchHunk } from '~/utils/tools'
import { isDesktop, revealInFolder } from '~~/modules/platform/desktop'

const targets = new WeakMap<MouseEvent, { tools?: ToolItem[], patch?: { path: string, hunks: PatchHunk[] } }>()

/** Associate the original tool or patch with the bubbling menu request, without serializing it into markup. */
export const workMenu = {
  tool(event: MouseEvent, tools: ToolItem[]) {
    if (!targets.get(event)?.tools) targets.set(event, { ...targets.get(event), tools })
  },
  patch(event: MouseEvent, path: string, hunks: PatchHunk[]) {
    targets.set(event, { ...targets.get(event), patch: { path, hunks } })
  }
}

/** @returns Workspace commands resolved from the clicked tool, file reference or diff. */
export function useWorkMenu() {
  const store = useSessionStore()
  const ssh = useSshStore()
  const { show } = useShow()
  const copy = useCopyText()
  const append = useState<string>('composer-append', () => '')

  const methods = {
    file(path: string, line = 0): Item[] {
      const meta = store.current?.meta
      if (!meta || !path) return []
      const full = absolutePath(path, meta.cwd)
      const relative = diff.relative(full, meta.cwd)
      const items: Item[] = []
      if (!meta.remote) items.push({ label: tt('Open file'), icon: 'file', run: () => show({ kind: 'file', path: full, lineStart: line, lineEnd: line }) })
      if (!meta.remote && !ssh.host && isDesktop()) items.push({ label: tt('Show in Finder'), icon: 'folder', run: () => revealInFolder(full) })
      items.push({ label: tt('Copy path'), icon: 'copy', run: () => copy(full, tt('Path copied')) })
      if (relative !== full) items.push({ label: tt('Copy relative path'), icon: 'link', run: () => copy(relative, tt('Relative path copied')) })
      return items
    },
    tools(tools: ToolItem[]): Item[] {
      const single = tools.length === 1 ? tools[0] : undefined
      const items: Item[] = [
        {
          label: tt('Copy arguments'), icon: 'code',
          run: () => copy(JSON.stringify(single ? single.input : tools.map(tool => tool.input), null, 2), tt('Copied'))
        },
        {
          label: tt('Copy JSON'), icon: 'clipboard',
          run: () => copy(JSON.stringify(single ?? tools, (_, value) => typeof value === 'bigint' ? String(value) : value, 2), tt('Copied'))
        }
      ]
      if (tools.some(tool => tool.output || tool.result)) items.push({
        label: tt('Copy result'), icon: 'copy',
        run: () => copy(tools.map(tool => tool.output || JSON.stringify(tool.result, null, 2)).join('\n\n'), tt('Copied'))
      })
      return items
    },
    resolve(event: MouseEvent, selection?: string) {
      const { tools, patch } = targets.get(event) ?? {}
      const items: Item[] = []
      const file = tools?.length === 1 ? tools[0]?.input.file_path : undefined
      if (patch) {
        const { path, hunks } = patch
        if (hunks.length) items.push({ label: tt('Copy changes'), icon: 'diff', run: () => copy(diff.format(path, hunks), tt('Copied')) })
        if (selection) items.push({
          label: tt('Add selected lines to prompt'), icon: 'plus',
          run() {
            append.value = path + '\n' + selection
          }
        })
      }
      const path = typeof file === 'string' ? file : patch?.path
      if (path) items.push(...methods.file(path))
      if (tools?.length) items.push(...methods.tools(tools))
      return { items, tools: !!tools?.length }
    }
  }
  return methods
}
