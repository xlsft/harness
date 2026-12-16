import { computed } from 'vue'
import { tt } from '~~/modules/locales/runtime'
import { ExtensionKind, type DetailTarget, type DiscoverItem } from '~/lib/extensions/types'
import { connectorStatus, type StatusView } from '~/lib/extensions/view'
import { statusLabel, type PluginContentsVM } from '~/lib/plugins/types'
import { useExtensionsStore } from '~/stores/extensions.store'
import { useSkillActions } from './useSkillActions'
import { usePluginActions } from './usePluginActions'
import { useExtensionDetail } from './useExtensionDetail'
import type { ExtensionAction } from '~/lib/extensions/commands'

interface Summary {
  title: string
  actions: ExtensionAction[]
  status?: StatusView
  description?: string
  reason?: string
  contents?: PluginContentsVM
  problems?: string[]
}

/**
 * Bind each selected extension to its summary and the actions the sheet can offer.
 * @param props Current target and project folder.
 * @param events Sheet navigation and catalog invalidation callbacks.
 * @returns The inspected detail, display model and commands for the sheet.
 */
export function useExtensionSheet(props: { target: DetailTarget, cwd: string }, events: {
  changed: () => void
  close: () => void
  select: (target: DetailTarget) => void
  openPlugin: (id: string) => void
}) {
  const store = useExtensionsStore()
  const cwd = () => props.cwd
  const selection = useExtensionDetail(() => props.target, cwd, events.changed)
  const { detail, discoverContents, run, isCurrent, note } = selection

  function closeAfterRemoval() {
    if (isCurrent()) events.close()
  }

  function select(target: DetailTarget) {
    if (isCurrent()) events.select(target)
  }

  const pluginActions = usePluginActions(cwd, run, {
    select: row => select({ kind: 'plugin', row }),
    isCurrent,
    notify: (message) => { if (isCurrent()) note.value = message },
    close: closeAfterRemoval
  })

  function installListing(item: DiscoverItem) {
    return run(async () => {
      const row = await store.installListing(item, props.cwd)
      select({ kind: 'plugin', row })
    })
  }

  const skillActions = useSkillActions(run, {
    detail,
    select: row => select({ kind: 'skill', row }),
    close: closeAfterRemoval
  })

  function listingActions(item: DiscoverItem): ExtensionAction[] {
    if (item.externalId) {
      const { external } = detail.value
      return [{
        key: 'store', primary: true, label: external?.installed ? tt('Stored') : tt('Store, pinned to this hash'),
        disabled: !external?.hash || external.installed, run: () => skillActions.install(item.externalId)
      }]
    }
    if (!item.pluginId) return []
    const label = item.kind === ExtensionKind.SKILL ? tt('Install the plugin that holds it') : tt('Install')
    return [{
      key: 'install', primary: true, label: item.installed ? tt('Installed') : label,
      disabled: item.installed || !!item.refusal, run: () => installListing(item)
    }]
  }

  const summary = computed<Summary>(() => {
    const target = props.target
    switch (target.kind) {
      case 'skill': {
        const { command, external } = target.row
        return {
          title: command?.name ?? external?.name ?? '',
          description: command?.description ?? external?.description,
          problems: command?.problems,
          actions: skillActions.forSkill(target.row, cwd, events.openPlugin)
        }
      }
      case 'plugin': {
        const { displayName, name, status, description, reason, contents, problems } = target.row.plugin
        return {
          title: displayName || name,
          status: { label: statusLabel(status), tone: status === 'active' ? 'ok' : status === 'disabled' ? 'muted' : 'warn' },
          description, reason, contents, problems,
          actions: pluginActions.forPlugin(target.row)
        }
      }
      case 'connector':
        return { title: target.row.name, status: connectorStatus(target.row.status), reason: target.row.statusDetail, actions: [] }
      case 'discover':
        return {
          title: target.item.name,
          status: { label: target.item.sourceLabel, tone: 'muted' },
          description: target.item.description || detail.value.external?.description,
          contents: discoverContents.value,
          actions: listingActions(target.item)
        }
      case 'marketplace':
        return { title: target.market.name, description: target.market.description, actions: pluginActions.forMarketplace(target.market) }
    }
  })

  return { summary, detail, facts: selection.facts, busy: selection.busy, note, revokeUi: pluginActions.revokeUi }
}
