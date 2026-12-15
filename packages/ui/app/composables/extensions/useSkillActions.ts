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

  return {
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
        const external = await store.installExternal(externalId, shown.hash)
        if (external) sheet?.select(create(ExtensionSkillSchema, { folder: external.folder, external }))
      }, 'Stored. It doesn\'t load until you approve it below.')
    },
    setApproval(skill: InstalledExternalSkill, approved: boolean) {
      const current = sheet?.detail.value
      return run(async () => {
        await store.setExternalApproval(skill.name, approved, approved ? skill.contentHash : '')
        if (current) current.approved = approved
      }, approved ? 'Approved on this device.' : 'It no longer loads here.')
    },
    remove: removal.skill
  }
}
