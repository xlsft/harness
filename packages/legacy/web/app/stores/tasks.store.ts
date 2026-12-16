import { defineStore } from 'pinia'
import { useSessionClient } from '~/lib/session/client'

/** Controls background work and retrieves the transcript of an individual agent. */
export const useTasksStore = defineStore('tasks', () => {
  const { session, client } = useSessionClient()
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
      return client('not connected').subagentTranscript(id, agentId)
    }
  }
  return { ...methods }
})
