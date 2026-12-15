import { computed } from 'vue'
import type { DiscoverItem, ExtensionConnector, ExtensionMarketplace, ExtensionPluginVM, ExtensionSkill, GetExternalSkillResponse, InstalledExternalSkill } from '~/lib/extensions/types'
import { installsLabel, shortDate } from '~/lib/extensions/view'
import { commandFacts, sourceLabel } from '~/lib/session/slashCommands'
import { tt } from '~~/modules/locales/runtime'

/** The catalog item selected in the extension sheet. */
export type DetailTarget
  = | { kind: 'skill', row: ExtensionSkill }
    | { kind: 'plugin', row: ExtensionPluginVM }
    | { kind: 'connector', row: ExtensionConnector }
    | { kind: 'discover', item: DiscoverItem }
    | { kind: 'marketplace', market: ExtensionMarketplace }

/** One labelled value or a slot for a structured plugin capability. */
export type ExtensionFact = { label: string } & (
  | { value: string, format?: 'code' | 'link' | 'muted' | 'warning' }
  | { slot: string }
)

function addInstalls(rows: ExtensionFact[], count: bigint) {
  const label = installsLabel(count)
  if (label) rows.push({ label: tt('Installs'), value: tt('{0}, as the source counts', [label]) })
}

function resolveStored(skill: InstalledExternalSkill): ExtensionFact[] {
  const rows: ExtensionFact[] = [{ label: tt('Source'), value: tt('skills.sh · {0}', [skill.id]) }]
  addInstalls(rows, skill.installs)
  if (skill.license) rows.push({ label: tt('License'), value: skill.license })
  rows.push(
    { label: tt('Pinned to'), value: skill.pinnedHash },
    { label: tt('On disk'), value: skill.contentHash },
    { label: tt('Folder'), value: skill.folder },
    { label: tt('Files'), value: skill.files.join(', ') }
  )
  return rows
}

function resolveSkill(skill: ExtensionSkill): ExtensionFact[][] {
  const groups = skill.external ? [resolveStored(skill.external)] : []
  const command = skill.command
  if (!command) return groups
  const rows: ExtensionFact[] = [{ label: tt('Source'), value: sourceLabel(command.source) }]
  const permissions = commandFacts(command)
  if (command.path && !skill.external) rows.push({ label: tt('File'), value: command.path })
  if (skill.updatedAt) rows.push({ label: tt('Changed'), value: shortDate(skill.updatedAt) })
  if (permissions.length) rows.push({ label: tt('What it may do'), value: permissions.join(' · ') })
  if (command.argumentHint) rows.push({ label: tt('Arguments'), value: command.argumentHint })
  if (command.skippedFields.length) rows.push({ label: tt('Ignored'), value: command.skippedFields.join(', '), format: 'muted' })
  return [...groups, rows]
}

function resolvePlugin({ plugin, publisher, license, homepage }: ExtensionPluginVM): ExtensionFact[] {
  const rows: ExtensionFact[] = []
  if (publisher) rows.push({ label: tt('Publisher'), value: publisher })
  rows.push({ label: tt('Source'), value: plugin.source || plugin.marketplace })
  if (plugin.version) rows.push({ label: tt('Version'), value: plugin.version + (plugin.pinned ? tt(', pinned') : '') })
  if (plugin.contentHash) {
    const commit = plugin.commit ? tt('commit {0},', [plugin.commit]) + ' ' : ''
    rows.push({ label: tt('Content'), value: commit + plugin.contentHash })
  }
  if (license) rows.push({ label: tt('License'), value: license })
  if (plugin.suggestedBy) rows.push({ label: tt('Asked for by'), value: plugin.suggestedBy })
  if (homepage) rows.push({ label: tt('Homepage'), value: homepage, format: 'link' })
  return rows
}

function resolveConnector(row: ExtensionConnector): ExtensionFact[] {
  const type = row.remote ? tt('Remote') : tt('Local')
  const badges = row.badges.length ? ' · ' + row.badges.join(', ') : ''
  return [
    { label: tt('Type'), value: `${type} (${row.transport})${badges}` },
    { label: row.remote ? 'URL' : tt('Runs'), value: row.endpoint, format: 'code' }
  ]
}

function resolveListing(item: DiscoverItem, external: GetExternalSkillResponse | null): ExtensionFact[] {
  const rows: ExtensionFact[] = []
  const source = item.externalId ? `${item.sourceLabel}: ${item.externalId}` : item.sourceLabel
  const license = external?.license || item.license
  if (item.publisher) rows.push({ label: tt('Publisher'), value: item.publisher })
  rows.push({ label: tt('Source'), value: source })
  if (item.version) rows.push({ label: tt('Version'), value: item.version })
  addInstalls(rows, external?.installs ?? item.installs)
  if (license) rows.push({ label: tt('License'), value: license })
  if (item.category) rows.push({ label: tt('Category'), value: item.category })
  if (item.updatedAt) rows.push({ label: tt('Updated'), value: shortDate(item.updatedAt) })
  if (external?.hash) rows.push({ label: tt('Would pin'), value: external.hash })
  if (item.homepage) rows.push({ label: tt('Homepage'), value: item.homepage, format: 'link' })
  return rows
}

function resolveMarketplace(market: ExtensionMarketplace): ExtensionFact[] {
  const rows: ExtensionFact[] = [{ label: tt('Source'), value: market.builtin ? tt('Ships with this client') : market.source }]
  if (market.commit) rows.push({ label: tt('Commit'), value: market.commit })
  if (market.updatedAt) rows.push({ label: tt('Fetched'), value: shortDate(market.updatedAt) })
  rows.push({ label: tt('Plugins'), value: tt('{0}, {1} installed', [market.pluginCount, market.installedCount]) })
  return rows
}

/**
 * Assemble ordered definition lists for the current extension.
 * @param target The selected catalog or installed item.
 * @param external Details fetched for a skill found in search.
 * @returns Separate metadata groups for stored files and the active command when both exist.
 */
export function useExtensionFacts(target: () => DetailTarget, external: () => GetExternalSkillResponse | null) {
  return computed<ExtensionFact[][]>(() => {
    const item = target()
    switch (item.kind) {
      case 'skill': return resolveSkill(item.row)
      case 'plugin': return [resolvePlugin(item.row)]
      case 'connector': return [resolveConnector(item.row)]
      case 'discover': return [resolveListing(item.item, external())]
      case 'marketplace': return [resolveMarketplace(item.market)]
    }
  })
}
