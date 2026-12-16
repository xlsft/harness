// MCP server fields shared by Extensions and the composer. The client keeps the logic (who manages what,
// approvals, the trust rule); the xlsft`s harness server keeps the registry, OAuth and the audit log.

import type { MessageFields } from '~~/modules/rpc/runtime/fields'
import { tt } from '~~/modules/locales/runtime'
import { create, type MessageInitShape } from '@bufbuild/protobuf'
import type {
  InspectMcpServerResponse,
  ListMcpServersResponse,
  McpCommand,
  McpResourceMention,
  McpServerEntry
} from '~/gen/harness/agent/v1/mcp_pb'
import { McpServerSource, McpServerState } from '~/gen/harness/agent/v1/mcp_pb'
import { ApprovalState, GetOAuthFlowResponse_State, ServerSchema, Transport, type AuditEntry, type GetOAuthFlowResponse, type ListAuditRequest, type SecretChanges, type Server, type StartOAuthResponse } from '~/gen/harness/mcp/v1/mcp_pb'

export { ApprovalState, GetOAuthFlowResponse_State, McpServerSource, McpServerState, Transport }
export type { AuditEntry, InspectMcpServerResponse, ListMcpServersResponse, McpCommand, McpResourceMention, McpServerEntry, Server }

/** Write-only secret changes sent on creation and update. */
export type McpSecretChanges = MessageFields<SecretChanges>

/** Editable server fields accepted by the generated MCP requests. */
export type McpServerInput = MessageInitShape<typeof ServerSchema>

/** Sign-in details used to open the authorization page. */
export type McpOAuthStart = Pick<StartOAuthResponse, 'flowId' | 'authorizationUrl'>

/** Polling result exposed to the connector editor. */
export type McpOAuthFlow = Pick<GetOAuthFlowResponse, 'state' | 'errorMessage'>

/** Audit filters supported by the settings page. */
export type McpAuditQuery = Partial<Pick<ListAuditRequest, 'serverId' | 'action' | 'limit' | 'cursor'>>

/** Local choices for the MCP tool permission editor. */
export type McpRule = '' | 'allow' | 'ask' | 'deny'

// The form's fields. Lists are one entry per line ("KEY=value" for maps), as people paste them.
export interface McpDraft {
  name: string
  transport: 'stdio' | 'http' | 'sse' | 'ws'
  enabled: boolean
  alwaysLoad: boolean
  command: string
  args: string
  env: string
  cwd: string
  url: string
  headers: string
  headersHelper: string
  requiresInteraction: boolean
  oauthClientId: string
  oauthScopes: string
  // Seconds; '' for the default.
  toolTimeout: string
  maxOutputChars: string
  allowedTools: string
  deniedTools: string
  // Secret values to set, "NAME=value" per line. Values are write-only: never filled in from the server.
  secrets: string
  // Stored secret names to remove.
  removeSecrets: string[]
}

export function emptyDraft(): McpDraft {
  return {
    name: '', transport: 'stdio', enabled: true, alwaysLoad: false, command: '', args: '', env: '', cwd: '', url: '', headers: '', headersHelper: '',
    requiresInteraction: false, oauthClientId: '', oauthScopes: '', toolTimeout: '', maxOutputChars: '', allowedTools: '', deniedTools: '', secrets: '', removeSecrets: []
  }
}

const TRANSPORTS: Record<McpDraft['transport'], Transport> = { stdio: Transport.STDIO, http: Transport.STREAMABLE_HTTP, sse: Transport.SSE, ws: Transport.WS }

export function transportName(t: Transport): McpDraft['transport'] {
  return t === Transport.SSE ? 'sse' : t === Transport.WS ? 'ws' : t === Transport.STREAMABLE_HTTP ? 'http' : 'stdio'
}

export const TRANSPORT_LABELS: Record<McpDraft['transport'], string> = { stdio: 'Local command (stdio)', http: 'Streamable HTTP', sse: 'SSE', ws: 'WebSocket' }

const lines = (s: string) => s.split('\n').map(l => l.trim()).filter(Boolean)
const words = (s: string) => s.split(/[\s,]+/).map(w => w.trim()).filter(Boolean)

// "KEY=value" lines; `sep` is ':' as well for headers.
export function parseMap(text: string, what: string, headers = false): Record<string, string> {
  const out: Record<string, string> = {}
  for (const line of lines(text)) {
    const m = headers ? /^([^:=\s]+)\s*[:=]\s*(.*)$/.exec(line) : /^([^=\s]+)=(.*)$/.exec(line)
    if (!m) throw new Error(`${what}: "${line}" is not ${headers ? 'Name: value' : 'NAME=value'}`)
    out[m[1]!] = m[2]!
  }
  return out
}

const mapText = (m: Record<string, string> | undefined, sep = '=') => Object.entries(m ?? {}).map(([k, v]) => `${k}${sep}${v}`).join('\n')

// The form's view of a server. Secret values are not in it: they are write-only.
export function draftOf(s: Server): McpDraft {
  return {
    ...emptyDraft(),
    name: s.name,
    transport: transportName(s.transport),
    enabled: s.enabled,
    alwaysLoad: s.alwaysLoad,
    command: s.stdio?.command ?? '',
    args: (s.stdio?.args ?? []).join('\n'),
    env: mapText(s.stdio?.env),
    cwd: s.stdio?.cwd ?? '',
    url: s.remote?.url ?? '',
    headers: mapText(s.remote?.headers, ': '),
    headersHelper: s.remote?.headersHelper ?? '',
    requiresInteraction: s.remote?.requiresUserInteraction ?? false,
    oauthClientId: s.remote?.oauth?.clientId ?? '',
    oauthScopes: (s.remote?.oauth?.scopes ?? []).join(' '),
    toolTimeout: s.toolTimeoutMs ? String(Number(s.toolTimeoutMs) / 1000) : '',
    maxOutputChars: s.maxOutputChars ? String(s.maxOutputChars) : '',
    allowedTools: s.allowedTools.join(' '),
    deniedTools: s.deniedTools.join(' ')
  }
}

function positive(text: string, what: string): number {
  if (!text.trim()) return 0
  const n = Number(text)
  if (!Number.isFinite(n) || n < 0) throw new Error(`${what} must be a positive number`)
  return n
}

// The server message of a form. `base` keeps what the form does not show (id, scope, overrides, target roles).
export function serverOf(d: McpDraft, base?: Server): McpServerInput {
  const stdio = d.transport === 'stdio'
  const { $typeName: _type, $unknown: _unknown, ...kept } = (base ?? {}) as Partial<Server>
  return {
    ...kept,
    name: d.name.trim(),
    transport: TRANSPORTS[d.transport],
    enabled: d.enabled,
    alwaysLoad: d.alwaysLoad,
    stdio: stdio ? { command: d.command.trim(), args: lines(d.args), env: parseMap(d.env, 'Environment'), cwd: d.cwd.trim() } : undefined,
    remote: stdio
      ? undefined
      : {
          url: d.url.trim(),
          headers: parseMap(d.headers, 'Headers', true),
          headersHelper: d.headersHelper.trim(),
          requiresUserInteraction: d.requiresInteraction,
          oauth: d.oauthClientId.trim() || d.oauthScopes.trim() ? { clientId: d.oauthClientId.trim(), scopes: words(d.oauthScopes), authorizationServer: base?.remote?.oauth?.authorizationServer ?? '' } : undefined
        },
    toolTimeoutMs: BigInt(Math.round(positive(d.toolTimeout, 'The time limit') * 1000)),
    maxOutputChars: Math.round(positive(d.maxOutputChars, 'The output limit')),
    allowedTools: words(d.allowedTools),
    deniedTools: words(d.deniedTools)
  }
}

export function secretChangesOf(d: McpDraft): McpSecretChanges {
  return { set: parseMap(d.secrets, 'Secrets'), remove: d.removeSecrets }
}

export interface StateView {
  label: string
  // A theme color token: ok, bad, muted.
  tone: 'ok' | 'bad' | 'muted'
}

export function stateView(e: McpServerEntry): StateView {
  switch (e.state) {
    case McpServerState.READY: return { label: tt('Ready'), tone: 'ok' }
    case McpServerState.DISABLED: return { label: tt('Off'), tone: 'muted' }
    case McpServerState.NEEDS_TRUST: return { label: tt('Folder not trusted'), tone: 'muted' }
    case McpServerState.NEEDS_APPROVAL: return { label: tt('Needs your approval'), tone: 'bad' }
    case McpServerState.DENIED: return { label: tt('Not allowed here'), tone: 'muted' }
    case McpServerState.NEEDS_AUTH: return { label: tt('Needs sign-in'), tone: 'bad' }
    case McpServerState.UNAVAILABLE: return { label: tt('Unavailable'), tone: 'bad' }
    default: return { label: tt('Unknown'), tone: 'muted' }
  }
}

// What the row offers.
export function canSignIn(e: McpServerEntry): boolean {
  const remote = e.source !== McpServerSource.DEVICE && e.server?.transport !== Transport.STDIO
  return remote && !!e.server?.id && e.state !== McpServerState.DISABLED && e.state !== McpServerState.NEEDS_TRUST
}

export function needsDecision(e: McpServerEntry): boolean {
  return e.state === McpServerState.NEEDS_APPROVAL || e.state === McpServerState.DENIED
}

// Where a new server can go. A personal stdio server always stays on the device; a remote one defaults to the account
// (the server keeps its sign-in), unless it is only reachable from here.
export function sourcesFor(transport: McpDraft['transport'], canManageOrg: boolean): { value: McpServerSource, label: string }[] {
  const out: { value: McpServerSource, label: string }[] = []
  if (transport !== 'stdio' && transport !== 'ws') out.push({ value: McpServerSource.ACCOUNT, label: tt('My account (every device)') })
  if (transport === 'ws') out.push({ value: McpServerSource.ACCOUNT, label: tt('My account (every device)') })
  if (transport !== 'ws') out.push({ value: McpServerSource.DEVICE, label: tt('This device only') })
  if (canManageOrg) out.push({ value: McpServerSource.ORG, label: tt('Everyone (organization)') })
  return out
}

export const AUDIT_ACTIONS: Record<string, string> = {
  call_tool: 'Tool call',
  stdio_launch: 'Started a local server',
  oauth_completed: 'Signed in',
  oauth_revoked: 'Signed out'
}

export function serverFrom(init: McpServerInput): Server {
  return create(ServerSchema, init)
}
