// EnterpriseApi: what the settings screens for running a server in an organization need from the server's AuditService,
// BillingService, DirectoryService, MfaService, PolicyService and SsoService. The rules live on the server; these screens show
// what it answers.

import type { ScimToken } from '~/gen/harness/auth/v1/directory_pb'
import type { PolicyChoice as PolicyChoiceMessage } from '~/gen/harness/auth/v1/managed_policy_pb'
import type { GetMfaStatusResponse, StartMfaEnrollmentResponse } from '~/gen/harness/auth/v1/mfa_pb'
import type { CreateRoleRequest, Permission } from '~/gen/harness/auth/v1/roles_pb'
import type { SsoCheck as SsoCheckMessage, SsoSettings as SsoSettingsMessage, TestSsoProviderResponse } from '~/gen/harness/auth/v1/sso_pb'
import type { MessageFields } from '~~/modules/rpc/runtime/fields'
import type { UserRole } from '~/lib/users/types'

export interface Access {
  role: UserRole
  capabilities: string[]
}

export interface RoleMapping {
  group: string
  role: UserRole
}

// --- single sign-on ------------------------------------------------------------------------------------------

export type SsoProtocol = 'oidc' | 'saml'

export interface SsoProviderView {
  id: string
  name: string
  protocol: SsoProtocol
  enabled: boolean
  issuer: string
  clientId: string
  // Write-only: set to change; empty keeps the stored one.
  clientSecret: string
  clientSecretSet: boolean
  clearClientSecret: boolean
  scopes: string[]
  idpEntityId: string
  idpSsoUrl: string
  idpCertificate: string
  emailAttribute: string
  nameAttribute: string
  usernameAttribute: string
  groupsAttribute: string
  autoCreateUsers: boolean
  allowedDomains: string[]
  allowedGroups: string[]
  roleMappings: RoleMapping[]
  // Read only: what to register at the identity provider.
  redirectUri: string
  samlAcsUrl: string
  samlEntityId: string
  samlMetadataUrl: string
}

export function emptySsoProvider(protocol: SsoProtocol = 'oidc'): SsoProviderView {
  return { id: '', name: '', protocol, enabled: false, issuer: '', clientId: '', clientSecret: '', clientSecretSet: false, clearClientSecret: false, scopes: [], idpEntityId: '', idpSsoUrl: '', idpCertificate: '', emailAttribute: '', nameAttribute: '', usernameAttribute: '', groupsAttribute: '', autoCreateUsers: true, allowedDomains: [], allowedGroups: [], roleMappings: [], redirectUri: '', samlAcsUrl: '', samlEntityId: '', samlMetadataUrl: '' }
}

/** One configuration check reported by the identity provider test. */
export type SsoCheck = MessageFields<SsoCheckMessage>

/** Identity provider diagnostics and their individual checks. */
export type SsoTestResult = MessageFields<TestSsoProviderResponse>

/** Server sign-in settings for the organization. */
export type SsoSettings = MessageFields<SsoSettingsMessage>

// --- second factor -------------------------------------------------------------------------------------------

/** Current MFA policy and remaining recovery codes. */
export type MfaStatus = MessageFields<GetMfaStatusResponse>

/** Setup secret and QR code for the current enrollment. */
export type MfaEnrollment = MessageFields<StartMfaEnrollmentResponse>

export interface MfaPolicy {
  required: boolean
  roles: UserRole[]
  exemptSso: boolean
}

// --- groups, provisioning ------------------------------------------------------------------------------------

export interface GroupView {
  id: string
  name: string
  // 'local', 'scim', 'sso' or 'ldap'; only local ones are edited here.
  source: string
  memberIds: string[]
}

/** Provisioning token metadata visible after creation. */
export type ScimTokenView = MessageFields<ScimToken>

export interface ScimState {
  roleMappings: RoleMapping[]
  tokens: ScimTokenView[]
  baseUrl: string
}

// --- quotas --------------------------------------------------------------------------------------------------

// Undefined: no limit at this level. 0 blocks all spending.
export interface QuotaLimits {
  dailyUsd?: number
  monthlyUsd?: number
}

export interface Quotas {
  users: Record<string, QuotaLimits>
  groups: Record<string, QuotaLimits>
  roles: Partial<Record<UserRole, QuotaLimits>>
  sessionUsd?: number
}

export interface UserQuotaStatus {
  own: QuotaLimits
  effective: QuotaLimits
  // 'user', 'group:<name>', 'role' or ''.
  dailySource: string
  monthlySource: string
  dailySpentUsd: number
  monthlySpentUsd: number
}

// --- audit ---------------------------------------------------------------------------------------------------

export interface AuditFilter {
  action: string
  actor: string
  target: string
  outcome: '' | 'success' | 'failure'
  from: string
  to: string
}

export interface AuditEventView {
  id: string
  at: string
  action: string
  outcome: string
  actorId: string
  actor: string
  actorIp: string
  targetType: string
  targetId: string
  target: string
  details: string
}

export interface CsvExport {
  csv: Uint8Array
  rows: number
  truncated: boolean
}

// --- managed policy ------------------------------------------------------------------------------------------

export interface ManagedPolicy {
  allowRules: string[]
  askRules: string[]
  denyRules: string[]
  managedRulesOnly: boolean
  sandboxRequired: boolean
  sandboxOutsideRefused: boolean
  restrictProviders: boolean
  allowedProviders: string[]
  personalProvidersDisabled: boolean
  personalHostsDisabled: boolean
  // Cloud sessions (docs/design/cloud-sessions.md).
  cloudDisabled: boolean
  cloudBypassPermissionsAllowed: boolean
  cloudEgressAllow: string[]
  cloudMaxSessionsPerUser: number
  cloudMaxSessionsPerGroup: number
  restrictMcpServers: boolean
  allowedMcpServers: string[]
  restrictPluginSources: boolean
  allowedPluginSources: string[]
  blockedPluginSources: string[]
  distributedMarketplaces: string[]
  distributedPlugins: string[]
  blockedPlugins: string[]
  restrictSkills: boolean
  allowedSkills: string[]
  blockedSkills: string[]
  externalSkillSearchDisabled: boolean
  // Built-in tool deferral forced on or off; null: each user chooses (deferBuiltinTools).
  deferBuiltinTools: boolean | null
  pluginUiDisabled: boolean
  pluginUiNetworkDisabled: boolean
  // Chat apps (Slack, Telegram) start no sessions; no session starts through the relay (phone, chat apps); nobody connects a
  // Telegram bot of their own.
  chatAppsDisabled: boolean
  remoteStartsDisabled: boolean
  personalChatBotsDisabled: boolean
  // The client versions allowed (X.Y.Z); '' is no bound.
  minClientVersion: string
  maxClientVersion: string
  // stable (default) or prerelease.
  releaseChannel: string
}

/** One selectable option from the managed policy. */
export type PolicyChoice = MessageFields<PolicyChoiceMessage>

export interface ManagedPolicyState {
  policy: ManagedPolicy
  updatedAt: string
  providers: PolicyChoice[]
  mcpServers: PolicyChoice[]
}

export function emptyManagedPolicy(): ManagedPolicy {
  return { allowRules: [], askRules: [], denyRules: [], managedRulesOnly: false, sandboxRequired: false, sandboxOutsideRefused: false, restrictProviders: false, allowedProviders: [], personalProvidersDisabled: false, personalHostsDisabled: false, cloudDisabled: false, cloudBypassPermissionsAllowed: false, cloudEgressAllow: [], cloudMaxSessionsPerUser: 0, cloudMaxSessionsPerGroup: 0, restrictMcpServers: false, allowedMcpServers: [], restrictPluginSources: false, allowedPluginSources: [], blockedPluginSources: [], distributedMarketplaces: [], distributedPlugins: [], blockedPlugins: [], restrictSkills: false, allowedSkills: [], blockedSkills: [], externalSkillSearchDisabled: false, minClientVersion: '', maxClientVersion: '', releaseChannel: 'stable', deferBuiltinTools: null, pluginUiDisabled: false, pluginUiNetworkDisabled: false, chatAppsDisabled: false, remoteStartsDisabled: false, personalChatBotsDisabled: false }
}

// --- roles (roles.proto, docs/design/roles.md) -------------------------------------------------------------

/** Permission available to the role editor. */
export type PermissionView = MessageFields<Permission>

export interface RoleView {
  id: string
  name: string
  description: string
  builtin: boolean
  // The caller may change it: custom, and every permission it has or gets is the caller's own.
  editable: boolean
  permissions: string[]
  memberCount: number
}

/** Role creation fields shared with the role editor. */
export type RoleInput = MessageFields<CreateRoleRequest>

export interface EnterpriseApi {
  access(): Promise<Access>

  listPermissions(): Promise<PermissionView[]>
  listRoles(): Promise<RoleView[]>
  createRole(r: RoleInput): Promise<RoleView>
  updateRole(id: string, r: RoleInput): Promise<RoleView>
  // A role somebody has is refused unless moveMembersToUser: then its members get the "user" role first.
  deleteRole(id: string, moveMembersToUser: boolean): Promise<void>

  listSso(): Promise<SsoProviderView[]>
  saveSso(p: SsoProviderView): Promise<SsoProviderView>
  deleteSso(id: string): Promise<void>
  testSso(p: SsoProviderView): Promise<SsoTestResult>
  getSsoSettings(): Promise<SsoSettings>
  setSsoSettings(s: SsoSettings): Promise<SsoSettings>

  mfaStatus(): Promise<MfaStatus>
  startMfa(): Promise<MfaEnrollment>
  confirmMfa(code: string): Promise<string[]>
  disableMfa(code: string): Promise<void>
  regenerateRecoveryCodes(code: string): Promise<string[]>
  getMfaPolicy(): Promise<MfaPolicy>
  setMfaPolicy(p: MfaPolicy): Promise<MfaPolicy>
  resetUserMfa(userId: string): Promise<void>

  listGroups(): Promise<GroupView[]>
  createGroup(name: string): Promise<GroupView>
  renameGroup(id: string, name: string): Promise<GroupView>
  deleteGroup(id: string): Promise<void>
  setGroupMembers(id: string, userIds: string[]): Promise<GroupView>

  getScim(): Promise<ScimState>
  setScimMappings(m: RoleMapping[]): Promise<RoleMapping[]>
  createScimToken(name: string): Promise<{ token: ScimTokenView, value: string }>
  revokeScimToken(id: string): Promise<void>

  getQuotas(): Promise<Quotas>
  setUserQuota(userId: string, l: QuotaLimits): Promise<void>
  setGroupQuota(groupId: string, l: QuotaLimits): Promise<void>
  setRoleQuota(role: UserRole, l: QuotaLimits): Promise<void>
  setSessionBudget(usd: number | undefined): Promise<void>
  getUserQuota(userId: string): Promise<UserQuotaStatus>
  exportUsage(o?: { from?: string, to?: string, userId?: string, groupId?: string }): Promise<CsvExport>

  listAudit(f: AuditFilter, pageToken?: string): Promise<{ events: AuditEventView[], nextPageToken: string }>
  listDecisions(o?: { sessionId?: string, userId?: string }): Promise<{ decisions: DecisionRecordView[] }>
  exportAudit(f: AuditFilter): Promise<CsvExport>

  getManagedPolicy(): Promise<ManagedPolicyState>
  setManagedPolicy(p: ManagedPolicy): Promise<ManagedPolicyState>
}

export const ROLE_LABEL: Record<string, string> = { admin: 'Admin', user: 'User', auditor: 'Auditor', billing: 'Billing' }
export const ROLE_HINT: Record<string, string> = {
  admin: 'Everything.',
  user: 'No administration.',
  auditor: 'Reads users, the audit log, usage, quotas and policy; changes nothing.',
  billing: 'Reads usage and sets quotas.'
}

/** Text from a limit field: empty means no limit, and the server refuses anything negative. */
export function parseLimit(text: string): number | undefined {
  const t = text.trim()
  if (!t) return undefined
  const n = Number(t)
  if (!Number.isFinite(n)) throw new Error(`Not an amount: ${text}`)
  return n
}

export function limitText(v: number | undefined): string {
  return v === undefined ? '' : String(v)
}

/** One entry per line, without blanks or repeats. */
export function lines(text: string): string[] {
  return [...new Set(text.split('\n').map(l => l.trim()).filter(Boolean))]
}

/** Browser CSV export retained for existing consumers. */
export { downloadCsv } from '~~/modules/platform/download'

// One decision of the auto mode classifier.
export interface DecisionRecordView {
  id: string
  toolName: string
  decision: string
  provider: string
  reason: string
  error: string
  inputPreview: string
  cached: boolean
  createdAt: string
}
