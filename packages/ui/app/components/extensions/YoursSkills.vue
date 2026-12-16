<script setup lang="ts">
import { useSkillActions } from '~/composables/extensions/useSkillActions'
// Yours > Skills: rows under their sources. A skill's switch follows the user across machines; one stored from search also waits for this
// device's approval, which is in its detail.
import type { RowMenuItem } from '~/lib/menu'
import { extensionCommands } from '~/lib/extensions/commands'
import type { ExtensionSkill, ExtensionSkillGroup } from '~/lib/extensions/types'
import { auditSummary, shortDate, skillTags, type StatusView } from '~/lib/extensions/view'

const props = defineProps<{ groups: ExtensionSkillGroup[], cwd: string, act: (f: () => Promise<unknown>, done?: string) => Promise<unknown> }>()
const emit = defineEmits<{ 'open': [ExtensionSkill], 'open-plugin': [string] }>()
const skillActions = useSkillActions(props.act)

function rowName(s: ExtensionSkill) {
  return s.command?.name ?? s.external?.name ?? ''
}

function statusOf(s: ExtensionSkill): StatusView | null {
  if (s.external && !s.external.approved) return s.external.changedOnDisk ? { label: tt('Changed on disk'), tone: 'bad' } : { label: tt('Needs approval'), tone: 'warn' }
  if (s.blockedByPolicy) return { label: tt('Blocked by your administrator'), tone: 'muted' }
  if (s.command && !s.command.enabled) return { label: tt('Off'), tone: 'muted' }
  if (s.command?.shadowedBy) return { label: tt('Replaced'), tone: 'muted' }
  return s.external ? auditSummary(s.external.audits) : null
}

function menu(row: ExtensionSkill): (RowMenuItem | null)[] {
  const items = skillActions.forSkill(row, () => props.cwd, id => emit('open-plugin', id))
  return extensionCommands.menu(() => emit('open', row), items)
}
</script>

<template>
  <ExtensionsGroup
    v-for="g in groups"
    :key="g.key"
    :title="g.title"
    :count="g.skills.length"
    :data-group="g.key"
  >
    <ExtensionsRow
      v-for="s in g.skills"
      :key="`${rowName(s)}:${s.command?.path}`"
      icon="page"
      :name="rowName(s)"
      :tags="skillTags(s)"
      :source="tt('from {0}', [g.title])"
      :description="s.command?.description ?? s.external?.description"
      :date="shortDate(s.updatedAt || s.external?.installedAt || '')"
      :status="statusOf(s)"
      :dim="!!s.command?.shadowedBy || (s.command && !s.command.enabled) || s.blockedByPolicy"
      :items="menu(s)"
      @open="emit('open', s)"
    />
  </ExtensionsGroup>
</template>
