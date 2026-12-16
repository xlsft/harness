import { Code, ConnectError, type Transport } from '@connectrpc/connect'
import { getServiceClient } from '~~/modules/rpc/runtime/client'
import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import { TerminalConnection, TerminalGoneError, webSocketOpener, type TerminalConnectionOptions, type TerminalLink } from './connection'
import type { TerminalsApi } from './types'

/** Owns the client endpoint and fresh tickets for terminal socket reconnects. */
export class ConnectTerminalsApi implements TerminalsApi {
  private client
  private link: TerminalLink

  // agentUrl is the client's base URL (the socket is served next to AgentService); WS is for tests.
  constructor(transport: Transport, agentUrl: string, WS?: typeof WebSocket) {
    this.client = getServiceClient(AgentService, transport)
    this.link = { attach: id => this.attach(id), open: webSocketOpener(agentUrl, WS) }
  }

  private async attach(terminalId: string) {
    try {
      const response = await this.client.attachTerminal({ terminalId })
      if (!response.terminal) throw new Error('the client returned no terminal')
      return response
    } catch (err) {
      if (ConnectError.from(err).code === Code.NotFound) throw new TerminalGoneError(terminalId)
      throw err
    }
  }

  connect(terminalId: string, ticket?: string, opts?: TerminalConnectionOptions) {
    const conn = new TerminalConnection(this.link, terminalId, ticket, opts)
    void conn.connect()
    return conn
  }
}
