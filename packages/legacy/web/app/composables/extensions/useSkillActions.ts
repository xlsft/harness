import { tt } from '~~/modules/locales/runtime'
import { extensionCommands, type ExtensionAction } from '~/lib/extensions/commands'
import { resolveExtensionFolderAction } from './useExtensionFolder'
import { create } from '@bufbuild/protobuf'
import { ExtensionSkillSchema } from '~/gen/harness/agent/v1/extensions_pb'
import type { ExtensionSkill, InstalledExternalSkill } from '~/lib/extensions/types'
import { useExtensionsStore } from '~/stores/extensions.store'
import { useExtensionRemoval } from './useExtensionRemoval'
import type { useExtensionDetail } from './useExtensionDetail'

/**
 * Share skill commands without mutating catalog rows.
 * @param run The owning view's submission, feedback and refresh lifecycle.
 * @param sheet Optional selection for local flags and the approval step after installation.
 * @returns Commands for the skill menu and detail sheet.
 */
export function useSkillActions(
  run: (action: () => Promise<unknown>, done?: string) => Promise<unknown>,
  sheet?: {
    detail: ReturnType<typeof useExtensionDetail>['detail']
    select: (row: ExtensionSkill) => void
    close: () => void
  }
) {
  const store = useExtensionsStore()
  const removal = useExtensionRemoval(run, sheet?.close)

  const actions = {
    toggleEnabled({ command }: ExtensionSkill) {
      if (!command) return
      const current = sheet?.detail.value
      const enabled = !(current?.enabled ?? command.enabled)
      return run(async () => {
        await store.setSkillEnabled(command.name, enabled)
        if (current) current.enabled = enabled
      })
    },
    install(externalId: string) {
      const shown = sheet?.detail.value.external
      if (!shown) return
      return run(async () => {
        const { skill: external } = await store.installExternalSkill({ id: externalId, hash: shown.hash })
        if (external) sheet?.select(create(ExtensionSkillSchema, { folder: external.folder, external }))
      }, 'Stored. It doesn\'t load until you approve it below.')
    },
    setApproval(skill: InstalledExternalSkill, approved: boolean) {
      const current = sheet?.detail.value
      return run(async () => {
        await store.setExternalSkillApproval({ name: skill.name, approved, contentHash: approved ? skill.contentHash : '' })
        if (current) current.approved = approved
      }, approved ? 'Approved on this device.' : 'It no longer loads here.')
    },
    remove: removal.skill
  }

  function forSkill(row: ExtensionSkill, cwd: () => string, openPlugin: (id: string) => void): ExtensionAction[] {
    const { command, external } = row
    const items: ExtensionAction[] = []
    const current = sheet?.detail.value
    if (current && external && (current.approved || !external.changedOnDisk)) {
      items.push(extensionCommands.approval(!!current.approved, value => actions.setApproval(external, value)))
    }
    if (command?.switchable && !row.blockedByPolicy) {
      items.push(extensionCommands.toggle(current?.enabled ?? command.enabled, !!command.shadowedBy, () => actions.toggleEnabled(row)))
    }
    if (row.pluginId) items.push({
      key: 'plugin', navigation: true, label: tt('Open its plugin'), run: () => openPlugin(row.pluginId)
    })
    const folder = resolveExtensionFolderAction(row.folder)
    if (folder) items.push({ key: 'folder', navigation: true, ...folder })
    if (external || (row.canRemove && (sheet || command))) items.push(extensionCommands.remove(() => actions.remove(row, cwd())))
    return items
  }

  return { ...actions, forSkill }
}
