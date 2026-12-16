import { create } from '@bufbuild/protobuf'
import type { Transport } from '@connectrpc/connect'
import { getServiceClient } from '~~/modules/rpc/runtime/client'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { BrowserViewportSchema, type BrowserAvailability } from '~/gen/harness/agent/v1/browser_pb'
import { BrowserConnection, webSocketOpener, type BrowserLink } from './connection'
import { presetPb, stateView, type BrowserApi, type BrowserInstallHandle, type OpenBrowserOptions } from './types'

/** Owns the cancellable install stream and authenticated socket for one host. */
export class ConnectBrowserApi implements BrowserApi {
  private client
  private openSocket: BrowserLink['socket']

  // agentUrl is the client's base URL (the socket is served next to AgentService); WS is for tests.
  constructor(transport: Transport, agentUrl: string, WS?: typeof WebSocket) {
    this.client = getServiceClient(AgentService, transport)
    this.openSocket = webSocketOpener(agentUrl, WS)
  }

  install(onProgress?: (downloaded: number, total: number) => void): BrowserInstallHandle {
    const abort = new AbortController()
    const done = (async () => {
      let out: BrowserAvailability | undefined
      for await (const r of this.client.installBrowser({}, { signal: abort.signal })) {
        onProgress?.(Number(r.downloadedBytes), Number(r.totalBytes))
        if (r.done) out = r.availability
      }
      return out
    })()
    return { done, cancel: () => abort.abort() }
  }

  open(sessionId: string, opts: OpenBrowserOptions = {}) {
    const link: BrowserLink = {
      open: async (id, first) => {
        const v = first ? opts.viewport : undefined
        const viewport = v
          ? create(BrowserViewportSchema, {
              preset: presetPb(v.preset),
              width: v.width ?? 0,
              height: v.height ?? 0,
              deviceScaleFactor: v.deviceScaleFactor ?? 0
            })
          : undefined
        const res = await this.client.openBrowser({
          sessionId: id,
          url: first ? opts.url ?? '' : '',
          viewport
        })
        return { state: stateView(res.state), ticket: res.ticket }
      },
      socket: this.openSocket
    }
    const conn = new BrowserConnection(link, sessionId, opts.connection)
    void conn.connect()
    return conn
  }
}
