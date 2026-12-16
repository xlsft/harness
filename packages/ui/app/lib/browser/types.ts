// BrowserApi: the session's real browser (a headless Chromium on the client's machine, shared by the Browser pane
// and the agent's Browser* tools; proto/harness/agent/v1/browser.proto). The RPCs manage it; the live view goes
// over a WebSocket (BrowserConnection, ./connection.ts): JPEG screencast frames and state updates come in, and
// navigation, tab commands, viewport changes and mouse / keyboard input go out.

import type { GetRealChromeResponse } from '~/gen/harness/agent/v1/real_browser_pb'
import type { MessageFields } from '~~/modules/rpc/runtime/fields'
import type { BrowserAvailability } from '~/gen/harness/agent/v1/browser_pb'
import { BrowserAvailability_Source } from '~/gen/harness/agent/v1/browser_pb'
import type { BrowserStateVM, ViewportPreset } from './state'
import type { PreviewServer } from '~/gen/harness/agent/v1/preview_pb'
import { PreviewServer_Status } from '~/gen/harness/agent/v1/preview_pb'
import type { BrowserConnection, BrowserConnectionOptions } from './connection'

export * from './state'

/** Installation and download capabilities reported by the host. */
export interface BrowserAvailabilityVM {
  available: boolean
  executable: string
  // "Google Chrome", "Chromium", "Microsoft Edge", "Brave", "Chrome for Testing".
  product: string
  source: 'none' | 'env' | 'system' | 'downloaded'
  // Whether install() can download Chrome for Testing for this platform, which version, and whether it is there.
  downloadable: boolean
  downloadVersion: string
  downloaded: boolean
  downloading: boolean
}

export interface OpenBrowserOptions {
  // Opens this URL in a new tab.
  url?: string
  // deviceScaleFactor is the page's device pixel ratio for a custom viewport (the display's, so the live view is
  // sharp); 0 or absent keeps the preset's.
  viewport?: { preset: ViewportPreset, width?: number, height?: number, deviceScaleFactor?: number }
  connection?: BrowserConnectionOptions
}

// A Chrome for Testing download being watched: done resolves with the availability afterwards; cancel stops watching
// (the client keeps downloading).
export interface BrowserInstallHandle {
  done: Promise<BrowserAvailabilityVM | undefined>
  cancel: () => void
}

// A dev server the client runs for the session (the agent's Preview* tools; preview.proto).
export interface PreviewServerVM {
  id: string
  name: string
  commandLine: string
  port: number
  url: string
  status: 'starting' | 'running' | 'exited' | 'stopped'
  exitCode: number
}

export type BrowserSiteAnswer = 'deny' | 'session' | 'always'

/** Availability, active attachment and approved sites for this session. */
export type RealChromeVM = MessageFields<GetRealChromeResponse>

export interface BrowserApi {
  // The user's own Chrome: whether one can be attached to, whether this session is, the sites allowed for good here.
  realChrome(sessionId?: string): Promise<RealChromeVM>
  useRealChrome(sessionId: string, on: boolean): Promise<void>
  respondToSite(sessionId: string, requestId: string, answer: BrowserSiteAnswer): Promise<void>
  revokeSite(site: string): Promise<string[]>
  // Starts or stops a recording as a GIF; stopping answers with where it was saved.
  record(sessionId: string, on: boolean): Promise<{ path: string }>
  // Which browser would run, or that none is found (then offer install()).
  availability(): Promise<BrowserAvailabilityVM>
  // Downloads the pinned Chrome for Testing build into the client's HARNESS_HOME, with progress.
  install(onProgress?: (downloaded: number, total: number) => void): BrowserInstallHandle
  // Starts the session's browser if needed and connects the live view (a harness session of the client's machine).
  open(sessionId: string, opts?: OpenBrowserOptions): BrowserConnection
  // Opens a new tab without creating a WebSocket connection; the visible BrowserPane connects separately.
  openUrl(sessionId: string, url: string): Promise<void>
  // The state without connecting (running false when the browser is stopped).
  listTabs(sessionId: string): Promise<BrowserStateVM>
  // Stops the browser (its profile stays; the tabs come back on the next open).
  close(sessionId: string): Promise<void>
  // Deletes cookies, cache and site storage of the session's browser profile.
  clearData(sessionId: string): Promise<void>
  // Renders a URL in a browser of its own (no session, no tabs of the user's) and answers with a JPEG of the top of
  // the page: the artifacts catalog's preview, taken outside the app's origin.
  captureScreenshot(url: string): Promise<{ jpeg: Uint8Array, width: number, height: number }>
  // The session's dev servers, oldest first, including ended ones.
  previewServers(sessionId: string): Promise<PreviewServerVM[]>
  stopPreview(sessionId: string, serverId: string): Promise<void>
  // A server's recent output, line by line.
  previewLogs(sessionId: string, serverId: string, opts?: { errorsOnly?: boolean }): Promise<string[]>
}

// ── conversions ──────────────────────────────────────────────────────────────

const PREVIEW_STATUS: Record<PreviewServer_Status, PreviewServerVM['status']> = {
  [PreviewServer_Status.UNSPECIFIED]: 'stopped',
  [PreviewServer_Status.STARTING]: 'starting',
  [PreviewServer_Status.RUNNING]: 'running',
  [PreviewServer_Status.EXITED]: 'exited',
  [PreviewServer_Status.STOPPED]: 'stopped'
}

export function previewServerView(s: PreviewServer): PreviewServerVM {
  return { id: s.serverId, name: s.name, commandLine: s.commandLine, port: s.port, url: s.url, status: PREVIEW_STATUS[s.status], exitCode: s.exitCode }
}

const SOURCE: Record<BrowserAvailability_Source, BrowserAvailabilityVM['source']> = {
  [BrowserAvailability_Source.UNSPECIFIED]: 'none',
  [BrowserAvailability_Source.ENV]: 'env',
  [BrowserAvailability_Source.SYSTEM]: 'system',
  [BrowserAvailability_Source.DOWNLOADED]: 'downloaded'
}

export function availabilityView(a: BrowserAvailability | undefined): BrowserAvailabilityVM {
  return {
    available: a?.available ?? false,
    executable: a?.executable ?? '',
    product: a?.product ?? '',
    source: a ? SOURCE[a.source] ?? 'none' : 'none',
    downloadable: a?.downloadable ?? false,
    downloadVersion: a?.downloadVersion ?? '',
    downloaded: a?.downloaded ?? false,
    downloading: a?.downloading ?? false
  }
}
