import type { EffortName, PermissionModeName } from '~/lib/session/types'
import { modelEfforts, startEffort } from '~/utils/composer'

/** Browser defaults shared by settings and the new-session screen. */
export interface SessionDefaults {
  cwd?: string
  worktree?: boolean
  model?: string
  // The model's engine when it is an ACP agent's ("acp:<agent id>"), and that agent's mode to start in.
  engine?: string
  acpMode?: string
  acpEffort?: string
  effort?: EffortName
  mode?: PermissionModeName
  // Default effort per model; levels differ between models.
  effortByModel?: Record<string, EffortName>
}

const SESSION_DEFAULTS_KEY = 'harness-new-session'

/** @returns Shared preferences and operations for settings and completed session drafts. */
export function useSessionDefaults() {
  const prefs = useState<SessionDefaults>('session-defaults', () => ({}))

  // A draft can stay open while another window updates its model preferences.
  function read(): SessionDefaults {
    if (typeof window === 'undefined') return prefs.value
    try {
      return JSON.parse(localStorage.getItem(SESSION_DEFAULTS_KEY) ?? '{}') ?? {}
    } catch {
      // Continue with the current window's defaults when storage is unavailable.
      return prefs.value
    }
  }

  function write(next: SessionDefaults) {
    prefs.value = next
    try {
      localStorage.setItem(SESSION_DEFAULTS_KEY, JSON.stringify(next))
    } catch {
      // Changes still apply to this window when persistence is disabled.
    }
  }

  const methods = {
    read,
    save<K extends keyof SessionDefaults>(key: K, value: SessionDefaults[K]) {
      // A server model chosen in Settings replaces any remembered agent.
      write({ ...read(), ...(key === 'model' && { engine: '' }), [key]: value })
    },
    remember(draft: Omit<SessionDefaults, 'cwd' | 'effortByModel'>) {
      // Folder selection comes from the route or editor, never a previous session.
      const { cwd: _cwd, ...current } = read()
      write({ ...current, ...draft })
    },
    effortOf(model: { id: string, efforts?: EffortName[], defaultEffort?: EffortName }) {
      return startEffort({
        own: prefs.value.effortByModel?.[model.id],
        recommended: model.defaultEffort,
        fallback: prefs.value.effort,
        levels: modelEfforts(model)
      })
    },
    setEffort(id: string, level: EffortName) {
      const current = read()
      write({ ...current, effortByModel: { ...current.effortByModel, [id]: level } })
    }
  }

  prefs.value = read()
  return { prefs, ...methods }
}
