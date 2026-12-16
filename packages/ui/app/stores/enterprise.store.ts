import { BillingService } from '~/gen/harness/auth/v1/billing_pb'
import { DirectoryService } from '~/gen/harness/auth/v1/directory_pb'
import { MfaService } from '~/gen/harness/auth/v1/mfa_pb'
import { RoleService } from '~/gen/harness/auth/v1/roles_pb'
import { SsoService } from '~/gen/harness/auth/v1/sso_pb'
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
    ...bindOperations(() => client().rpc(BillingService), ['setUserQuota', 'setGroupQuota', 'setSessionBudget']),
    ...bindOperations(() => client().rpc(DirectoryService), ['deleteGroup', 'revokeScimToken']),
    ...bindOperations(() => client().rpc(MfaService), [
      'getMfaStatus', 'startMfaEnrollment', 'confirmMfaEnrollment', 'regenerateRecoveryCodes', 'disableMfa', 'resetUserMfa'
    ]),
    ...bindOperations(() => client().rpc(RoleService), ['deleteRole']),
    ...bindOperations(() => client().rpc(SsoService), ['deleteSsoProvider']),
    ...bindOperations(() => client().enterprise(), [
      'listGroups', 'createGroup', 'setGroupMembers',
      'listPermissions', 'listRoles', 'createRole', 'updateRole',
      'getQuotas', 'getUserQuota', 'setRoleQuota',
      'getManagedPolicy', 'setManagedPolicy', 'getMfaPolicy', 'setMfaPolicy',
      'getScim', 'setScimMappings', 'createScimToken',
      'getSsoSettings', 'setSsoSettings', 'listSso', 'saveSso', 'testSso',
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
