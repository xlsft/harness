// TerminalsApi: shells in a PTY on the client's machine for the terminal pane (harness.agent.v1 terminal RPCs,
// proto/harness/agent/v1/terminal.proto). The RPCs manage terminals; the interactive I/O goes over a WebSocket
// (TerminalConnection, ./connection.ts).
//
// A terminal belongs to a session of the client's machine (sessions of other machines are refused) or is
// standalone. It keeps running when the pane disconnects; connecting again replays its recent output (~256 KB).

import type { CreateTerminalRequest, CreateTerminalResponse, TerminalInfo as TerminalInfoMessage } from '~/gen/harness/agent/v1/terminal_pb'
import type { MessageFields } from '~~/modules/rpc/runtime/fields'
import type { TerminalConnection, TerminalConnectionOptions } from './connection'

/** Shell metadata with a local identifier and an exit code only after termination. */
export type TerminalInfo = Omit<MessageFields<TerminalInfoMessage>, 'terminalId'> & {
  id: TerminalInfoMessage['terminalId']
}

/** Omit the session for a standalone terminal and leave unspecified fields to the client. */
export type CreateTerminalOptions = Partial<MessageFields<CreateTerminalRequest>>

/** Both creation and attachment require a resolved terminal alongside its one-time ticket. */
export type TerminalTicket = Omit<MessageFields<CreateTerminalResponse>, 'terminal'> & {
  terminal: TerminalInfo
}

/** Shell lifecycle operations and interactive attachment. */
export interface TerminalsApi {
  // Starts a shell; connect to it with connect(terminal.id, ticket).
  create(opts: CreateTerminalOptions): Promise<TerminalTicket>
  // A fresh ticket to (re)connect to a terminal. TerminalConnection calls it on its own.
  attach(terminalId: string): Promise<TerminalTicket>
  // The terminals of a session, or all terminals of the client when sessionId is omitted; oldest first.
  list(sessionId?: string): Promise<TerminalInfo[]>
  // Ends the shell (if still running) and forgets the terminal.
  kill(terminalId: string): Promise<void>
  // Resizes without a connection (a connected pane uses TerminalConnection.resize).
  resize(terminalId: string, cols: number, rows: number): Promise<void>
  // Opens the interactive connection; with a ticket from create/attach it is used for the first connect.
  connect(terminalId: string, ticket?: string, opts?: TerminalConnectionOptions): TerminalConnection
}
