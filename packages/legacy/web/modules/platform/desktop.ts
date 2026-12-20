import { tt } from '~~/modules/locales/runtime'
import type { DeepLink } from '~/lib/deeplink'
import { type SoundName, playSound } from '~/lib/sound'
// The desktop shell (packages/desktop, Tauri 2). Inside it the UI gets its agent endpoint and sign-in from
// the shell, which owns the harness-client sidecar, and can use native dialogs and Finder. In a browser
// none of this exists and isDesktop() is false. Tauri modules load lazily so the web build does not need them.

/** Desktop versions reported by the sidecar when the server requires an upgrade. */
export interface DesktopUpgrade {
  current: string
  minimum: string
  serverVersion: string
  saved: boolean
}

export interface AuthStatus {
  incompatible?: DesktopUpgrade
  signed_in: boolean
  email?: string
  name?: string
  server?: string
  role?: string
  error?: string
}

export type LoginEvent
  = | { event: 'code', verification_uri: string, user_code: string }
    | { event: 'signed_in', server: string, email: string }
    | { event: 'error', message: string, incompatible?: DesktopUpgrade }

export interface Endpoint {
  url: string
  token: string
}

export const isDesktop = () => import.meta.client && '__TAURI_INTERNALS__' in window

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke<T>(cmd, args)
}

/** What the machine's administrator configured (deploy/mdm): a server set here is the only one offered. */
export interface MachineConfig {
  serverUrl: string
  disableUpdates: boolean
  updateMirrorUrl: string
}

export const authStatus = () => invoke<AuthStatus>('auth_status')
export const machineConfig = () => invoke<MachineConfig>('machine_config')
export const agentEndpoint = () => invoke<Endpoint>('agent_endpoint')
export const logout = () => invoke<null>('logout')
export const cancelLogin = () => invoke<null>('cancel_login')

/**
 * Listen before starting device sign-in so early shell events reach the form.
 * @param server Selected sign-in server.
 * @param onEvent Receive verification codes and the final result.
 * @param theme Encoded presentation tokens for the verification page.
 * @returns Listener cleanup once the shell accepts the command.
 */
export async function login(server: string, onEvent: (e: LoginEvent) => void, theme?: string): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event')
  const unlisten = await listen<LoginEvent>('login-event', e => onEvent(e.payload))
  try {
    await invoke('login', { server, theme })
    return unlisten
  } catch (cause) {
    unlisten()
    throw cause
  }
}

/** Native folder picker; null when cancelled. */
export async function pickFolder(defaultPath?: string): Promise<string | null> {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const picked = await open({ directory: true, multiple: false, defaultPath: defaultPath || undefined })
  return typeof picked === 'string' ? picked : null
}

/** Native save dialog for a download; the chosen path or null when cancelled (nothing is written then). */
export async function saveFileDialog(defaultName: string): Promise<string | null> {
  const { save } = await import('@tauri-apps/plugin-dialog')
  return save({ defaultPath: defaultName })
}

/** Writes a download's bytes to the path the save dialog returned (the shell's save_file command). */
export const writeDownload = (path: string, bytes: Uint8Array) => invoke<null>('save_file', { path, bytes: Array.from(bytes) })

/**
 * A system notification: through the shell in the desktop app, the browser's Notification API on the web.
 * Asks for permission the first time; does nothing when it is refused. `sound` plays our own motif alongside it,
 * so the four kinds of news stay apart by ear.
 */
export async function notify(title: string, body: string, sound?: SoundName) {
  if (isDesktop()) {
    const n = await import('@tauri-apps/plugin-notification')
    if (!(await n.isPermissionGranted()) && (await n.requestPermission()) !== 'granted') return
    n.sendNotification({ title, body })
  } else {
    if (!('Notification' in window)) return
    if (Notification.permission === 'default') await Notification.requestPermission()
    if (Notification.permission !== 'granted') return
    new Notification(title, { body })
  }
  if (sound) playSound(sound)
}

/**
 * Open a link in the system browser on desktop or in an isolated tab on the web.
 * @param url Absolute destination supplied by the feature.
 */
export async function openExternal(url: string) {
  if (!isDesktop()) {
    if (!URL.canParse(url)) return
    const target = new URL(url)
    if (target.protocol !== 'https:' && target.protocol !== 'http:') return
    const link = document.createElement('a')
    link.href = target.href
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    link.click()
    return
  }
  const { openUrl } = await import('@tauri-apps/plugin-opener')
  await openUrl(url)
}

/** Shows a file in Finder / Explorer. */
export async function revealInFolder(path: string) {
  const { revealItemInDir } = await import('@tauri-apps/plugin-opener')
  await revealItemInDir(path)
}

/** Opens a file with its default application. */
export async function openWithDefaultApp(path: string) {
  const { openPath } = await import('@tauri-apps/plugin-opener')
  await openPath(path)
}

/**
 * Quitting the app (⌘Q, the menu, closing the window) asks `check` first: a message to confirm with a native
 * dialog, or '' to quit at once. Returns a stop function.
 */
export async function guardQuit(check: () => string): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event')
  return listen('quit-requested', async () => {
    const warning = check()
    if (warning) {
      const { ask } = await import('@tauri-apps/plugin-dialog')
      const quit = await ask(warning, { title: tt('Quit xlsft`s harness?'), kind: 'warning', okLabel: 'Quit', cancelLabel: tt('Cancel') })
      if (!quit) return
    }
    await invoke('confirm_quit')
  })
}

/** A native yes/no warning. */
export async function askConfirm(message: string, title: string, okLabel: string): Promise<boolean> {
  const { ask } = await import('@tauri-apps/plugin-dialog')
  return ask(message, { title, kind: 'warning', okLabel, cancelLabel: tt('Not now') })
}

/** What the shell's updater says about this build (src-tauri/src/update.rs). held: a newer release exists, above the
 * maximum version the organization's managed policy allows, so it isn't offered. */
export type UpdateCheck
  = | { state: 'unavailable', reason: string, current: string }
    | { state: 'up_to_date', current: string }
    | { state: 'held', current: string, version: string, max: string }
    | { state: 'available', current: string, version: string, notes: string }

/** maxVersion/releaseChannel: managed update policy; the shell enforces both and verifies every download. */
export const updateCheck = (maxVersion = '', releaseChannel = 'stable') => invoke<UpdateCheck>('update_check', { maxVersion, releaseChannel })
/** Downloads, verifies and installs the update the last check found; the app keeps running until updateRestart. */
export const updateInstall = () => invoke<null>('update_install')
export const updateRestart = () => invoke<null>('update_restart')

/** harness:// links the shell checked and queued (src-tauri/src/deeplink.rs), oldest first; taking them empties the queue. */
export const takeDeepLinks = () => invoke<DeepLink[]>('take_deep_links')

/** Calls back whenever the shell queued links. Returns a stop function. */
export async function onDeepLinks(f: () => void): Promise<() => void> {
  const { listen } = await import('@tauri-apps/api/event')
  return listen('deep-link', () => f())
}

/** The theme's ground colour as the window background (seen before the page paints and while resizing). */
export async function setWindowGround(color: string) {
  if (!isDesktop()) return
  const probe = document.createElement('span')
  probe.style.color = color
  document.body.appendChild(probe)
  const m = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g)
  probe.remove()
  if (!m || m.length < 3) return
  const hex = '#' + m.slice(0, 3).map(v => Math.round(Number(v)).toString(16).padStart(2, '0')).join('')
  await invoke('set_ground', { color: hex })
}

/** @returns Installed desktop applications that can open a workspace folder. */
export function listFolderTargets() {
  return invoke<string[]>('folder_targets')
}

/**
 * @param target Name returned by the desktop application's directory picker.
 * @param path Absolute local workspace directory.
 * @returns Completion of the native launch request.
 */
export function openFolder(target: string, path: string) {
  return invoke<null>('open_folder', { target, path })
}
