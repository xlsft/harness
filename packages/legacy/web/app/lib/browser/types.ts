import type { BrowserAvailability, BrowserViewport } from '~/gen/harness/agent/v1/browser_pb'
import type { ViewportPreset } from './state'
import type { BrowserConnection, BrowserConnectionOptions } from './connection'

export * from './state'

/** Optional opening URL, viewport overrides and connection retry policy. */
export interface OpenBrowserOptions {
  // Opens this URL in a new tab.
  url?: string
  // deviceScaleFactor is the page's device pixel ratio for a custom viewport (the display's, so the live view is
  // sharp); 0 or absent keeps the preset's.
  viewport?: { preset: ViewportPreset } & Partial<Pick<BrowserViewport, 'width' | 'height' | 'deviceScaleFactor'>>
  connection?: BrowserConnectionOptions
}

/** Cancelling the progress subscription leaves the client download running. */
export interface BrowserInstallHandle {
  done: Promise<BrowserAvailability | undefined>
  cancel: () => void
}

/** Long-lived operations bound to one client and its browser endpoint. */
export interface BrowserApi {
  install(onProgress?: (downloaded: number, total: number) => void): BrowserInstallHandle
  open(sessionId: string, opts?: OpenBrowserOptions): BrowserConnection
}
