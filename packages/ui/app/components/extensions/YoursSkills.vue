<script setup lang="ts">
import { useExtensionRemoval } from '~/composables/extensions/useExtensionRemoval'
// Yours > Skills: rows under their sources. A skill's switch follows the user across machines; one stored from search also waits for this
// device's approval, which is in its detail.
import type { RowMenuItem } from '~/lib/menu'
import { resolveExtensionFolderAction } from '~/composables/extensions/useExtensionFolder'
import type { ExtensionSkill, ExtensionSkillGroup } from '~/lib/extensions/types'
import { auditSummary, shortDate, skillTags, type StatusView } from '~/lib/extensions/view'

const props = defineProps<{ groups: ExtensionSkillGroup[], cwd: string, act: (f: () => Promise<unknown>, done?: string) => Promise<unknown> }>()
const emit = defineEmits<{ 'open': [ExtensionSkill], 'open-plugin': [string] }>()
const store = useExtensionsStore()
const removal = useExtensionRemoval(props.act)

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

function menu(s: ExtensionSkill): (RowMenuItem | null)[] {
  const items: (RowMenuItem | null)[] = [{ label: tt('Open'), run: () => emit('open', s) }]
  const c = s.command
  if (c?.switchable && !s.blockedByPolicy) {
    items.push({ label: c.enabled ? tt('Turn off') : tt('Turn on'), disabled: !!c.shadowedBy, run: () => props.act(() => store.setSkillEnabled(c.name, !c.enabled)) })
  }
  if (s.pluginId) items.push({ label: tt('Open its plugin'), run: () => emit('open-plugin', s.pluginId) })
  const folder = resolveExtensionFolderAction(s.folder)
  if (folder) items.push(folder)
  if (s.external || (s.canRemove && c)) {
    items.push(null, { label: tt('Remove'), run: () => removal.skill(s, props.cwd) })
  }
  return items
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
