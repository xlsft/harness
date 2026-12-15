import { defineStore } from 'pinia'
import { bindOperations } from '~/lib/operations'
import { useSessionClient } from '~/lib/session/client'
import type { McpApi } from '~/lib/mcp/types'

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
    listMcpAudit: (...args: Parameters<McpApi['audit']>) => client().mcp().audit(...args)
  }

  return { connected, ...methods }
})
