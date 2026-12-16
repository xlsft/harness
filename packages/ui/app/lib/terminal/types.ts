import type { TerminalConnection, TerminalConnectionOptions } from './connection'

/** Opens the socket for interactive I/O using the one-time ticket when available. */
export interface TerminalsApi {
  connect(terminalId: string, ticket?: string, opts?: TerminalConnectionOptions): TerminalConnection
}
