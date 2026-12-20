import type { BrowserAction, BrowserState, BrowserTab, BrowserViewport } from '~/gen/harness/agent/v1/browser_pb'
import { BrowserAction_Phase, BrowserViewport_Preset } from '~/gen/harness/agent/v1/browser_pb'

/** Named viewport profile or explicit device dimensions. */
export type ViewportPreset = 'desktop' | 'tablet' | 'mobile' | 'custom'

/** Displayed viewport in CSS pixels with input and scaling settings. */
export interface BrowserViewportVM {
  preset: ViewportPreset
  // CSS px.
  width: number
  height: number
  deviceScaleFactor: number
  mobile: boolean
  touch: boolean
}

/** One open tab and its navigation state. */
export interface BrowserTabVM {
  // "t1", "t2", ...
  id: string
  url: string
  title: string
  loading: boolean
  // Absolute URL of the page's icon; empty when unknown.
  favicon: string
  // Console errors and uncaught exceptions since the page loaded.
  consoleErrors: number
  canGoBack: boolean
  canGoForward: boolean
  active: boolean
}

/** Visible state of a browser session. */
export interface BrowserStateVM {
  sessionId: string
  // Whether the browser process runs (it starts again on open or on the agent's next tool call).
  running: boolean
  tabs: BrowserTabVM[]
  activeTabId: string
  viewport: BrowserViewportVM
  // Hosts the agent may use in this session without asking again (approved this session).
  allowedSites: string[]
  // The user took the browser over: the agent's action tools fail meanwhile.
  takenOver: boolean
  // The tabs are in the user's own Chrome, not a profile of this session's.
  realChrome: boolean
  // A recording runs, and where the last one went (on the session's machine).
  recording: boolean
  lastRecording: string
}

/** Agent action shown in the overlay, with positions in CSS pixels. */
export interface BrowserActionVM {
  toolUseId: string
  phase: 'started' | 'finished'
  // navigate, back, forward, reload, click, double_click, type, key, scroll, snapshot, screenshot, eval, tabs,
  // console, network, wait.
  kind: string
  tabId: string
  ref: string
  x?: number
  y?: number
  rect?: { x: number, y: number, width: number, height: number }
  label: string
  // 'finished' only: empty on success.
  error: string
  url: string
}

/** One screencast frame with a viewport in CSS pixels and image scale. */
export interface BrowserFrame {
  tabId: string
  seq: number
  width: number
  height: number
  scale: number
  scrollX: number
  scrollY: number
  // Seconds (the browser's clock).
  timestamp: number
  mime: string
  data: Uint8Array<ArrayBuffer>
}

/** Button identified by a mouse input event. */
export type BrowserMouseButton = 'left' | 'middle' | 'right' | 'none'

/** Mouse input in CSS pixels relative to the active viewport. */
export interface BrowserMouseInput {
  tab?: string
  event: 'move' | 'down' | 'up' | 'wheel'
  x: number
  y: number
  button?: BrowserMouseButton
  clickCount?: number
  deltaX?: number
  deltaY?: number
  // modifierMask(event).
  modifiers?: number
}

/** Keyboard input for the focused browser tab. */
export interface BrowserKeyInput {
  tab?: string
  event: 'down' | 'up' | 'char'
  // KeyboardEvent.key / .code; text is what a printable key types.
  key: string
  code?: string
  text?: string
  keyCode?: number
  modifiers?: number
}

const PRESET: Record<BrowserViewport_Preset, ViewportPreset> = {
  [BrowserViewport_Preset.UNSPECIFIED]: 'desktop',
  [BrowserViewport_Preset.DESKTOP]: 'desktop',
  [BrowserViewport_Preset.TABLET]: 'tablet',
  [BrowserViewport_Preset.MOBILE]: 'mobile',
  [BrowserViewport_Preset.CUSTOM]: 'custom'
}

/** @param p Selected profile. @returns The matching protocol preset. */
export function presetPb(p: ViewportPreset): BrowserViewport_Preset {
  switch (p) {
    case 'tablet': return BrowserViewport_Preset.TABLET
    case 'mobile': return BrowserViewport_Preset.MOBILE
    case 'custom': return BrowserViewport_Preset.CUSTOM
    default: return BrowserViewport_Preset.DESKTOP
  }
}

/** @param v Optional viewport. @returns Normalized viewport dimensions and input settings. */
export function viewportView(v: BrowserViewport | undefined): BrowserViewportVM {
  return {
    preset: v ? PRESET[v.preset] ?? 'desktop' : 'desktop',
    width: v?.width ?? 1280,
    height: v?.height ?? 800,
    deviceScaleFactor: v?.deviceScaleFactor || 1,
    mobile: v?.mobile ?? false,
    touch: v?.touch ?? false
  }
}

/** @param t Protocol tab. @returns The tab shown in the browser toolbar. */
export function tabView(t: BrowserTab): BrowserTabVM {
  return {
    id: t.tabId,
    url: t.url,
    title: t.title,
    loading: t.loading,
    favicon: t.faviconUrl,
    consoleErrors: t.consoleErrors,
    canGoBack: t.canGoBack,
    canGoForward: t.canGoForward,
    active: t.active
  }
}

/** @param s Current snapshot. @returns Browser state with defaults for an absent snapshot. */
export function stateView(s: BrowserState | undefined): BrowserStateVM {
  return {
    sessionId: s?.sessionId ?? '',
    running: s?.running ?? false,
    tabs: (s?.tabs ?? []).map(tabView),
    activeTabId: s?.activeTabId ?? '',
    viewport: viewportView(s?.viewport),
    allowedSites: [...(s?.allowedSites ?? [])],
    takenOver: s?.takenOver ?? false,
    realChrome: s?.realChrome ?? false,
    recording: s?.recording ?? false,
    lastRecording: s?.lastRecording ?? ''
  }
}

/** @param a Protocol action. @returns Display state with an optional target rectangle. */
export function actionView(a: BrowserAction): BrowserActionVM {
  const r = a.rect
  return {
    toolUseId: a.toolUseId,
    phase: a.phase === BrowserAction_Phase.FINISHED ? 'finished' : 'started',
    kind: a.kind,
    tabId: a.tabId,
    ref: a.ref,
    x: a.x,
    y: a.y,
    rect: r.length === 4 ? { x: r[0]!, y: r[1]!, width: r[2]!, height: r[3]! } : undefined,
    label: a.label,
    error: a.error,
    url: a.url
  }
}

/** @param e DOM event modifiers. @returns The modifier bits used by browser input. */
export function modifierMask(e: { altKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, shiftKey?: boolean }) {
  return (e.altKey ? 1 : 0) | (e.ctrlKey ? 2 : 0) | (e.metaKey ? 4 : 0) | (e.shiftKey ? 8 : 0)
}

/** @param a Browser activity. @returns A readable action name and optional target. */
export function actionLabel(a: Pick<BrowserActionVM, 'kind' | 'label'>) {
  const kind = a.kind.replace(/_/g, ' ')
  return a.label ? `${kind} · ${a.label}` : kind
}
