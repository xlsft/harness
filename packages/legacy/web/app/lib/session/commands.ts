import { AgentService } from '~/gen/harness/agent/v1/agent_pb'
import type { SessionTransport } from '~~/modules/rpc/runtime/types'
import { inlineShells } from './inlineShells'

export { RAN_PREFIX } from './delivery'
const FILE_SUGGESTION_LIMIT = 8
const MCP_RESOURCE_LIMIT = 4

/** @returns Per-session compaction locks and remembered code block commands. */
export function createCommandState() {
  return {
    compacting: {} as Record<string, boolean>,
    inlineShells: inlineShells.read()
  }
}

type Owner = ReturnType<typeof createCommandState> & {
  transport: Pick<SessionTransport,
    'suggestNextPrompt' | 'rpc' | 'compact' | 'getContextUsage' | 'runShellCommand' | 'stopShellCommand'
  > | null
  subscribe(id: string): void
}

/**
 * Define composer lookups and commands that run outside the message queue.
 * @param newUuid Allocate an ID shared by the shell request and its stream events.
 * @returns Actions bound by Pinia to the current session store.
 */
export function defineCommandActions(newUuid: () => string) {
  return {
    async suggestFiles(id: string, query: string) {
      return (await this.transport?.rpc(AgentService).suggestFiles({ sessionId: id, query, limit: FILE_SUGGESTION_LIMIT }))?.paths ?? []
    },

    async suggestNextPrompt(id: string) {
      return (await this.transport?.suggestNextPrompt(id)) ?? ''
    },

    // A session's MCP prompts, as slash commands. Failing is fine: the menu then has what it has without them.
    async mcpCommands(id: string) {
      try {
        return (await this.transport?.rpc(AgentService).listMcpCommands({ sessionId: id }))?.commands ?? []
      } catch {
        return []
      }
    },

    // A session's MCP resources, for @-mentions.
    async mcpResources(id: string, query: string) {
      try {
        return (await this.transport?.rpc(AgentService).listMcpResources({ sessionId: id, query, limit: MCP_RESOURCE_LIMIT }))?.resources ?? []
      } catch {
        return []
      }
    },

    // The Compacted event adds the card. Suppress duplicate requests for the same session.
    async compact(id: string, instructions = '') {
      if (!this.transport || this.compacting[id]) return
      this.compacting[id] = true
      try {
        await this.transport.compact(id, instructions)
      } finally {
        this.compacting[id] = false
      }
    },

    async contextUsage(id: string) {
      if (!this.transport) throw new Error('not connected')
      return this.transport.getContextUsage(id)
    },

    // Tag the command before dispatch because its stream event can precede the RPC response.
    async runShell(id: string, command: string, opts: { inline?: boolean } = {}) {
      const body = command.trim()
      if (!body || !this.transport) return ''
      this.subscribe(id)
      const uuid = newUuid()
      if (opts.inline) {
        this.inlineShells[uuid] = { command: body, done: false }
        inlineShells.save(this.inlineShells)
      }
      await this.transport.runShellCommand(id, uuid, body)
      return uuid
    },

    async stopShell(id: string, commandId: string) {
      await this.transport?.stopShellCommand(id, commandId)
    }
  } satisfies ThisType<Owner>
}
