import { defineStore } from 'pinia'
import { computed } from 'vue'
import { useSessionStore } from './session.store'
import type { EnterpriseApi } from '~/lib/enterprise/types'
import type { McpApi } from '~/lib/mcp/types'

/** Provides enterprise operations for the active session connection. */
export const useEnterpriseStore = defineStore('enterprise', () => {
  const session = useSessionStore()
  const connected = computed<boolean>(() => !!session.transport)

  function client() {
    if (!session.transport) throw new Error('Not connected')
    return session.transport
  }

  const methods = {
    confirmMfa: (...args: Parameters<EnterpriseApi['confirmMfa']>) => client().enterprise().confirmMfa(...args),
    createGroup: (...args: Parameters<EnterpriseApi['createGroup']>) => client().enterprise().createGroup(...args),
    createRole: (...args: Parameters<EnterpriseApi['createRole']>) => client().enterprise().createRole(...args),
    createScimToken: (...args: Parameters<EnterpriseApi['createScimToken']>) => client().enterprise().createScimToken(...args),
    deleteGroup: (...args: Parameters<EnterpriseApi['deleteGroup']>) => client().enterprise().deleteGroup(...args),
    deleteRole: (...args: Parameters<EnterpriseApi['deleteRole']>) => client().enterprise().deleteRole(...args),
    deleteSso: (...args: Parameters<EnterpriseApi['deleteSso']>) => client().enterprise().deleteSso(...args),
    disableMfa: (...args: Parameters<EnterpriseApi['disableMfa']>) => client().enterprise().disableMfa(...args),
    exportAudit: (...args: Parameters<EnterpriseApi['exportAudit']>) => client().enterprise().exportAudit(...args),
    exportUsage: (...args: Parameters<EnterpriseApi['exportUsage']>) => client().enterprise().exportUsage(...args),
    getManagedPolicy: (...args: Parameters<EnterpriseApi['getManagedPolicy']>) => client().enterprise().getManagedPolicy(...args),
    getMfaPolicy: (...args: Parameters<EnterpriseApi['getMfaPolicy']>) => client().enterprise().getMfaPolicy(...args),
    getQuotas: (...args: Parameters<EnterpriseApi['getQuotas']>) => client().enterprise().getQuotas(...args),
    getScim: (...args: Parameters<EnterpriseApi['getScim']>) => client().enterprise().getScim(...args),
    getSsoSettings: (...args: Parameters<EnterpriseApi['getSsoSettings']>) => client().enterprise().getSsoSettings(...args),
    getUserQuota: (...args: Parameters<EnterpriseApi['getUserQuota']>) => client().enterprise().getUserQuota(...args),
    listAudit: (...args: Parameters<EnterpriseApi['listAudit']>) => client().enterprise().listAudit(...args),
    listDecisions: (...args: Parameters<EnterpriseApi['listDecisions']>) => client().enterprise().listDecisions(...args),
    listGroups: (...args: Parameters<EnterpriseApi['listGroups']>) => client().enterprise().listGroups(...args),
    listMcpAudit: (...args: Parameters<McpApi['audit']>) => client().mcp().audit(...args),
    listPermissions: (...args: Parameters<EnterpriseApi['listPermissions']>) => client().enterprise().listPermissions(...args),
    listRoles: (...args: Parameters<EnterpriseApi['listRoles']>) => client().enterprise().listRoles(...args),
    listSso: (...args: Parameters<EnterpriseApi['listSso']>) => client().enterprise().listSso(...args),
    mfaStatus: (...args: Parameters<EnterpriseApi['mfaStatus']>) => client().enterprise().mfaStatus(...args),
    regenerateRecoveryCodes: (...args: Parameters<EnterpriseApi['regenerateRecoveryCodes']>) => client().enterprise().regenerateRecoveryCodes(...args),
    resetUserMfa: (...args: Parameters<EnterpriseApi['resetUserMfa']>) => client().enterprise().resetUserMfa(...args),
    revokeScimToken: (...args: Parameters<EnterpriseApi['revokeScimToken']>) => client().enterprise().revokeScimToken(...args),
    saveSso: (...args: Parameters<EnterpriseApi['saveSso']>) => client().enterprise().saveSso(...args),
    setGroupMembers: (...args: Parameters<EnterpriseApi['setGroupMembers']>) => client().enterprise().setGroupMembers(...args),
    setGroupQuota: (...args: Parameters<EnterpriseApi['setGroupQuota']>) => client().enterprise().setGroupQuota(...args),
    setManagedPolicy: (...args: Parameters<EnterpriseApi['setManagedPolicy']>) => client().enterprise().setManagedPolicy(...args),
    setMfaPolicy: (...args: Parameters<EnterpriseApi['setMfaPolicy']>) => client().enterprise().setMfaPolicy(...args),
    setRoleQuota: (...args: Parameters<EnterpriseApi['setRoleQuota']>) => client().enterprise().setRoleQuota(...args),
    setScimMappings: (...args: Parameters<EnterpriseApi['setScimMappings']>) => client().enterprise().setScimMappings(...args),
    setSessionBudget: (...args: Parameters<EnterpriseApi['setSessionBudget']>) => client().enterprise().setSessionBudget(...args),
    setSsoSettings: (...args: Parameters<EnterpriseApi['setSsoSettings']>) => client().enterprise().setSsoSettings(...args),
    setUserQuota: (...args: Parameters<EnterpriseApi['setUserQuota']>) => client().enterprise().setUserQuota(...args),
    startMfa: (...args: Parameters<EnterpriseApi['startMfa']>) => client().enterprise().startMfa(...args),
    testSso: (...args: Parameters<EnterpriseApi['testSso']>) => client().enterprise().testSso(...args),
    updateRole: (...args: Parameters<EnterpriseApi['updateRole']>) => client().enterprise().updateRole(...args)
  }

  return { connected, ...methods }
})
