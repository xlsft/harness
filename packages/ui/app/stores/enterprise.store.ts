import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import { McpService } from '~/gen/harness/mcp/v1/mcp_pb'
import type { McpAuditQuery } from '~/lib/mcp/types'

const MCP_AUDIT_PAGE_SIZE = 50

/** Provides enterprise operations for the active session connection. */
export const useEnterpriseStore = defineStore('enterprise', () => {
  const { client, connected } = useSessionClient()

  const methods = {
    ...bindOperations(() => client().enterprise(), [
      'listGroups', 'createGroup', 'setGroupMembers', 'deleteGroup',
      'listPermissions', 'listRoles', 'createRole', 'updateRole', 'deleteRole',
      'getQuotas', 'getUserQuota', 'setGroupQuota', 'setRoleQuota', 'setUserQuota', 'setSessionBudget',
      'getManagedPolicy', 'setManagedPolicy', 'getMfaPolicy', 'setMfaPolicy',
      'mfaStatus', 'startMfa', 'confirmMfa', 'disableMfa', 'resetUserMfa', 'regenerateRecoveryCodes',
      'getScim', 'setScimMappings', 'createScimToken', 'revokeScimToken',
      'getSsoSettings', 'setSsoSettings', 'listSso', 'saveSso', 'testSso', 'deleteSso',
      'listAudit', 'listDecisions', 'exportAudit', 'exportUsage'
    ]),
    async listMcpAudit(query: McpAuditQuery) {
      const { entries, nextCursor } = await client().rpc(McpService).listAudit({
        serverId: query.serverId ?? '', action: query.action ?? '', limit: query.limit ?? MCP_AUDIT_PAGE_SIZE, cursor: query.cursor ?? ''
      })
      return { entries, nextCursor }
    }
  }

  return { connected, ...methods }
})
