// UsersApi over harness.auth.v1.AdminService, on the same connect transport (and agent token) as AgentService:
// the client forwards these calls to the server (packages/client/server/coreproxy.go).

import { Code, ConnectError, type Transport } from '@connectrpc/connect'
import { getServiceClient } from '~~/modules/rpc/runtime/client'
import {
  AdminService,
  LdapLocalLogin,
  type AdminUser,
  type LdapConfig
} from '~/gen/harness/auth/v1/admin_pb'
import { User_Role, UserSource } from '~/gen/harness/auth/v1/auth_pb'
import { permissionModeName, permissionModePb } from '~/lib/session/protocol/permissionMode'
import type { PermissionModeName } from '~/lib/session/types'
import type { LdapSettings, NewUser, UserRole, UsersApi, UserView } from './types'

// The role of a message: its role id when the server sends one (custom roles read as ROLE_UNSPECIFIED in the enum).
export function roleName(r: User_Role, id?: string): UserRole {
  if (id) return id
  if (r === User_Role.ADMIN) return 'admin'
  if (r === User_Role.AUDITOR) return 'auditor'
  if (r === User_Role.BILLING) return 'billing'
  return 'user'
}

const SOURCE: Partial<Record<UserSource, UserView['source']>> = { [UserSource.LOCAL]: 'local', [UserSource.LDAP]: 'ldap', [UserSource.SSO]: 'sso', [UserSource.SCIM]: 'scim' }

export function userView(u: AdminUser): UserView {
  return {
    id: u.id,
    name: u.name,
    username: u.username,
    email: u.email,
    role: roleName(u.role, u.roleId),
    source: SOURCE[u.source] ?? 'local',
    mfaEnabled: u.mfaEnabled,
    groups: u.groups,
    disabled: u.disabled,
    disabledReason: u.disabledReason,
    createdAt: u.createdAt,
    lastSignInAt: u.lastSignInAt,
    lastSeenAt: u.lastSeenAt,
    image: u.image,
    isSelf: u.isSelf
  }
}

// The enum for a built-in; a custom role goes as role_id with ROLE_UNSPECIFIED here.
export const rolePb = (r: UserRole) => ({ admin: User_Role.ADMIN, auditor: User_Role.AUDITOR, billing: User_Role.BILLING, user: User_Role.USER } as Record<string, User_Role>)[r] ?? User_Role.UNSPECIFIED
const role = rolePb

export function ldapView(c: LdapConfig | undefined): LdapSettings {
  return {
    enabled: c?.enabled ?? false,
    urls: c?.urls ?? [],
    startTls: c?.startTls ?? false,
    caCert: c?.caCert ?? '',
    skipVerify: c?.skipVerify ?? false,
    bindDn: c?.bindDn ?? '',
    bindPassword: '',
    bindPasswordSet: c?.bindPasswordSet ?? false,
    clearBindPassword: false,
    userBaseDn: c?.userBaseDn ?? '',
    userFilter: c?.userFilter ?? '',
    usernameAttribute: c?.usernameAttribute ?? '',
    emailAttribute: c?.emailAttribute ?? '',
    nameAttribute: c?.nameAttribute ?? '',
    allowedGroupDn: c?.allowedGroupDn ?? '',
    adminGroupDn: c?.adminGroupDn ?? '',
    roleMappings: (c?.roleMappings ?? []).map(m => ({ group: m.group, role: roleName(m.role, m.roleId) })),
    autoCreateUsers: c?.autoCreateUsers ?? true,
    localLogin: c?.localLogin === LdapLocalLogin.BREAK_GLASS ? 'break_glass' : 'fallback',
    breakGlassLogins: c?.breakGlassLogins ?? [],
    timeoutMs: c?.timeoutMs ?? 5000
  }
}

export function ldapConfig(s: LdapSettings) {
  return {
    enabled: s.enabled,
    urls: s.urls.map(u => u.trim()).filter(Boolean),
    startTls: s.startTls,
    caCert: s.caCert,
    skipVerify: s.skipVerify,
    bindDn: s.bindDn,
    bindPassword: s.bindPassword,
    clearBindPassword: s.clearBindPassword,
    userBaseDn: s.userBaseDn,
    userFilter: s.userFilter,
    usernameAttribute: s.usernameAttribute,
    emailAttribute: s.emailAttribute,
    nameAttribute: s.nameAttribute,
    allowedGroupDn: s.allowedGroupDn,
    adminGroupDn: s.adminGroupDn,
    roleMappings: s.roleMappings.filter(m => m.group.trim()).map(m => ({ group: m.group.trim(), role: rolePb(m.role), roleId: m.role })),
    autoCreateUsers: s.autoCreateUsers,
    localLogin: s.localLogin === 'break_glass' ? LdapLocalLogin.BREAK_GLASS : LdapLocalLogin.FALLBACK,
    breakGlassLogins: s.breakGlassLogins.map(l => l.trim()).filter(Boolean),
    timeoutMs: s.timeoutMs
  }
}

export class ConnectUsersApi implements UsersApi {
  private client

  constructor(transport: Transport) {
    this.client = getServiceClient(AdminService, transport)
  }

  async isAdmin() {
    try {
      await this.client.listUsers({ limit: 1 })
      return true
    } catch (e) {
      // Not an admin, or a client too old to forward AdminService.
      if (e instanceof ConnectError && e.code !== Code.Unavailable) return false
      throw e
    }
  }

  async list(query = '') {
    return (await this.client.listUsers({ query })).users.map(userView)
  }

  async create(u: NewUser) {
    const r = await this.client.createUser({ ...u, role: role(u.role), roleId: u.role })
    return { user: userView(r.user!), generatedPassword: r.generatedPassword }
  }

  async setRole(userId: string, r: UserRole) {
    return userView((await this.client.setRole({ userId, role: role(r), roleId: r })).user!)
  }

  async setDisabled(userId: string, disabled: boolean, reason = '') {
    return userView((await this.client.setDisabled({ userId, disabled, reason })).user!)
  }

  async getLdap() {
    return ldapView((await this.client.getLdapConfig({})).config)
  }

  async setLdap(s: LdapSettings) {
    return ldapView((await this.client.setLdapConfig({ config: ldapConfig(s) })).config)
  }

  async testLdap(s: LdapSettings) {
    const r = await this.client.testLdapConnection({ config: ldapConfig(s) })
    return { ok: r.ok, message: r.message }
  }

  async testLdapUser(s: LdapSettings, login: string) {
    const r = await this.client.testLdapUser({ config: ldapConfig(s), login })
    return { found: r.found, message: r.message, dn: r.dn, username: r.username, email: r.email, name: r.name, groups: r.groups, allowed: r.allowed, admin: r.admin, role: roleName(r.role, r.roleId), userId: r.userId }
  }

  async getModePolicy() {
    return (await this.client.getPermissionModePolicy({})).policy?.disabledModes.map(permissionModeName) ?? []
  }

  async setModePolicy(disabled: PermissionModeName[]) {
    const r = await this.client.setPermissionModePolicy({ policy: { disabledModes: disabled.map(permissionModePb) } })
    return r.policy?.disabledModes.map(permissionModeName) ?? []
  }
}
