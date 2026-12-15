import { defineStore } from 'pinia'
import { useSessionStore } from './session.store'

/** Controls background work and retrieves the transcript of an individual agent. */
export const useTasksStore = defineStore('tasks', () => {
  const session = useSessionStore()
  const methods = {
    async backgroundTool(id: string, tool: string) {
      await session.transport?.backgroundToolCall(id, tool, 'user')
    },
    async stopTask(id: string, taskId: string) {
      await session.transport?.stopTask(id, taskId)
    },

    async stopSubagent(id: string, agentId: string) {
      await session.transport?.stopSubagent(id, agentId)
    },

    async stopWorkflow(id: string, workflowId: string) {
      await session.transport?.stopWorkflow(id, workflowId)
    },

    async subagentTranscript(id: string, agentId: string) {
      if (!session.transport) throw new Error('not connected')
      return session.transport.subagentTranscript(id, agentId)
    }
  }
  return { ...methods }
})
