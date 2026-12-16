import { tt } from '~~/modules/locales/runtime'
import type { IconName } from '~~/modules/ui/utils/icons'

interface Shortcut {
  icon: IconName
  label?: () => string
  kbd?: string
}

interface PaneDefinition {
  title: () => string
  width: number
  minWidth?: number
  controls?: false
  settingsMenu?: boolean
  header?: Shortcut & { compact?: boolean }
  tool?: Shortcut & { feature?: string, localOnly?: boolean }
}

const definitions = {
  details: {
    title: () => tt('Overview'),
    width: 264,
    minWidth: 240,
    controls: false,
    header: { compact: true, icon: 'tasks', label: () => tt('Tasks') }
  },
  terminal: {
    title: () => tt('Terminal'),
    width: 600,
    settingsMenu: true,
    header: { compact: true, icon: 'terminal', kbd: 'meta+j' },
    tool: { icon: 'term', kbd: 'meta+j' }
  },
  browser: {
    title: () => tt('Browser'),
    width: 600,
    settingsMenu: true,
    header: { icon: 'globe' },
    tool: { icon: 'globe-stand', kbd: 'meta+shift+b' }
  },
  files: {
    title: () => tt('Files'),
    width: 640,
    header: { icon: 'folder' },
    tool: { icon: 'folder', kbd: 'meta+shift+e' }
  },
  diff: {
    title: () => tt('Changes'),
    width: 600,
    header: { icon: 'diff' },
    tool: { icon: 'diff' }
  },
  sidechat: {
    title: () => tt('Side chat'),
    width: 600,
    tool: { icon: 'chat', kbd: 'meta+;', feature: 'side_chat' }
  },
  tasks: {
    title: () => tt('Tasks'),
    width: 600,
    tool: { icon: 'diamond', label: () => tt('Background tasks'), feature: 'background_tasks' }
  },
  agents: {
    title: () => tt('Agents'),
    width: 600,
    tool: { icon: 'ai', feature: 'sub_sessions' }
  },
  simulator: {
    title: () => tt('iOS Simulator'),
    width: 480,
    tool: { icon: 'phone', localOnly: true }
  },
  artifact: {
    title: () => tt('Artifacts'),
    width: 640
  },
  sentfile: {
    title: () => tt('File'),
    width: 640
  },
  visual: {
    title: () => tt('Visual'),
    width: 640
  },
  plugin: {
    title: () => tt('Plugin'),
    width: 480
  }
} satisfies Record<string, PaneDefinition>

/** Stable names used in links and persisted workspace layouts. */
export type PaneName = keyof typeof definitions

/** Layout constraints and action metadata shared by the host, menus and persisted layouts. */
export const PANE_REGISTRY: Record<PaneName, PaneDefinition> = definitions

/** Validate an untrusted name from local storage or a route. */
export function isPane(name: string): name is PaneName {
  return Object.hasOwn(PANE_REGISTRY, name)
}

/** Resolve the actions visible in one surface for the current session. */
export function paneActions(surface: 'header' | 'tool', local = false, unsupported: readonly string[] = []) {
  return (Object.keys(PANE_REGISTRY) as PaneName[]).flatMap((pane) => {
    const entry = PANE_REGISTRY[pane]
    const action = entry[surface]
    if (!action) return []
    if (surface === 'tool') {
      if (entry.tool?.localOnly && !local) return []
      if (entry.tool?.feature && unsupported.includes(entry.tool.feature)) return []
    }
    return [{ pane, compact: entry.header?.compact, icon: action.icon, kbd: action.kbd, label: (action.label ?? entry.title)() }]
  })
}
