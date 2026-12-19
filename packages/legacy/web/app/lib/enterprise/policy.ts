import { tt } from '~~/modules/locales/runtime'
import type { ManagedPolicyView } from '~~/modules/rpc/runtime/types'

/** Permission fields in enforcement order, with their editor and effective policy labels. */
export const POLICY_RULES = [
  { key: 'denyRules', label: tt('Deny'), summary: tt('Denied') },
  { key: 'askRules', label: tt('Ask'), summary: tt('Always asks') },
  { key: 'allowRules', label: tt('Allow'), summary: tt('Allowed') }
] as const

/** Unconditional plugin lists share the same line editor and request conversion. */
export const POLICY_PLUGIN_LISTS = [
  { key: 'blockedPluginSources', label: tt('Blocked plugin sources'), example: '', description: tt('The same forms, checked first.') },
  { key: 'distributedMarketplaces', label: tt('Distributed marketplaces'), example: 'name=source', description: tt(', one per line: registered on every device.') },
  { key: 'distributedPlugins', label: tt('Distributed plugins'), example: 'name@marketplace', description: tt(', one per line: fetched on every device and kept on. Each device still approves what runs on it.') },
  { key: 'blockedPlugins', label: tt('Blocked plugins'), example: 'name@marketplace', description: tt(', one per line.') }
] as const

/** Cloud limits with numeric wire values and editable text drafts. */
export const POLICY_CLOUD_LIMITS = [
  { key: 'cloudMaxSessionsPerUser', label: tt('Per user') },
  { key: 'cloudMaxSessionsPerGroup', label: tt('Per group') }
] as const

/** Update channels shared by the policy editor and effective summary. */
export const POLICY_RELEASE_CHANNELS = [
  { value: 'stable', label: tt('Stable') },
  { value: 'prerelease', label: tt('Prerelease') }
]

function resolveVersionBounds({ minClientVersion: min, maxClientVersion: max }: ManagedPolicyView) {
  if (min && max) return tt('{0} to {1}', [min, max])
  if (min) return tt('{0} or newer', [min])
  if (max) return tt('Up to {0}', [max])
}

/**
 * @param policy Effective rules merged by the client for the signed-in user.
 * @returns Visible restrictions in display order, including explicitly empty allow lists.
 */
export function resolvePolicyRows(policy: ManagedPolicyView) {
  const rows: { label: string, value: string, format?: 'code' | 'version' }[] = []
  function add(label: string, value: string | undefined, format?: 'code' | 'version') {
    if (value) rows.push({ label, value, format })
  }

  for (const rule of POLICY_RULES) add(rule.summary, policy[rule.key].join(', '), 'code')
  if (policy.managedRulesOnly) add(tt('Your rules'), tt('Ignored: only these rules count.'))
  add(tt('Modes off'), policy.disabledModes.join(', '))
  add(tt('Sandbox'), [
    policy.sandboxRequired && 'required',
    policy.sandboxOutsideRefused && 'no running outside it'
  ].filter(Boolean).join(', '))
  if (policy.restrictProviders) add(tt('Providers'), policy.allowedProviders.join(', ') || 'none')
  if (policy.personalProvidersDisabled) add(tt('Personal providers'), tt('Not allowed.'))
  add(tt('Skills'), [
    policy.restrictSkills && tt('Only {0}.', [policy.allowedSkills.join(', ') || 'none']),
    policy.blockedSkills.length > 0 && tt('Blocked: {0}.', [policy.blockedSkills.join(', ')]),
    policy.externalSkillSearchDisabled && tt('External skill search is off.')
  ].filter(Boolean).join(' '))
  if (policy.pluginUiDisabled || policy.pluginUiNetworkDisabled) {
    add(tt('Plugin panes'), policy.pluginUiDisabled ? tt('Off.') : tt('No network.'))
  }
  add(tt('Remote starts'), [
    policy.remoteStartsDisabled && tt('Remote starts are off.'),
    policy.chatAppsDisabled && tt('Chat apps are off.')
  ].filter(Boolean).join(' '))
  if (policy.localModelsDisabled) add(tt('Local models'), tt('Not allowed.'))
  if (policy.restrictMcpServers) add(tt('MCP servers'), policy.allowedMcpServers.join(', ') || 'none')
  if (policy.deferBuiltinTools !== undefined) {
    add(tt('Rarely used tools'), policy.deferBuiltinTools ? tt('Loaded on demand.') : tt('Always loaded.'))
  }
  add(tt('Client versions'), resolveVersionBounds(policy), 'version')
  add(tt('Release channel'), POLICY_RELEASE_CHANNELS.find(channel => channel.value === policy.releaseChannel)?.label ?? policy.releaseChannel)
  return rows
}
