<script setup lang="ts">
import { VList } from 'virtua/vue'
import { toggled, type ImportHandle } from '~/lib/import/types'
import {
  EMPTY_SELECTION,
  canImport,
  filterProjects,
  formatBytes,
  importRequest,
  manualItems,
  newSessions,
  sectionRows,
  selectAllState,
  selectionTotal,
  toggleAll,
  type ClaudeImportProject,
  type ClaudeImportScan,
  type ClaudeSelection,
  type ClaudeSectionRow
} from '~/lib/import/claudeCode'
import { useImportForm } from '~/composables/forms/useImportForm'

defineEmits<{ back: [] }>()

const store = useSessionStore()
const query = ref<string>('')
const { selection, ready, scan, scanning, error, run, start, cancel, again } = useImportForm<ClaudeImportScan, ClaudeSelection>({
  createSelection: () => ({ ...EMPTY_SELECTION, sections: new Set(), projects: new Set() }),
  read: imports => imports.scanClaude(),
  ready: (preview): boolean => canImport(preview, selection.value),
  execute: (imports, handlers): ImportHandle => imports.runClaude(importRequest(selection.value), handlers),
  settled: () => store.quietly(store.refreshList())
})

const rows = computed(() => (scan.value ? sectionRows(scan.value) : []))
const manual = computed(() => (scan.value ? manualItems(scan.value) : []))
const visible = computed(() => filterProjects(scan.value?.projects ?? [], query.value))
const allState = computed(() => selectAllState(visible.value, selection.value.projects))
const total = computed(() => (scan.value ? selectionTotal(scan.value, selection.value) : { items: 0, sessions: 0, bytes: 0 }))
const secretsMatter = computed(() => selection.value.sections.has('settings') || selection.value.sections.has('mcp'))
watch([() => selection.value.sections.has('settings'), () => selection.value.sections.has('mcp')], () => {
  selection.value.includeSecrets = false
}, { flush: 'sync' })
const totalLine = computed(() => {
  const parts = []
  if (total.value.items) parts.push(`${total.value.items} config ${total.value.items === 1 ? 'item' : 'items'}`)
  if (total.value.sessions) parts.push(`${total.value.sessions} ${total.value.sessions === 1 ? 'session' : 'sessions'} (${formatBytes(total.value.bytes)})`)
  return parts.length ? parts.join(' and ') : 'Nothing chosen yet'
})

function selectAll() {
  selection.value.projects = toggleAll(visible.value, selection.value.projects)
}

function projectLine(p: ClaudeImportProject) {
  const fresh = newSessions(p).length
  const sessions = `${p.sessionCount} ${p.sessionCount === 1 ? 'session' : 'sessions'}`
  const date = p.newestAt ? new Date(p.newestAt).toLocaleDateString() : ''
  const state = fresh === 0 ? 'nothing new' : p.importedCount ? `${p.importedCount} already imported` : ''
  return [sessions, formatBytes(p.totalBytes), date, state].filter(Boolean).join(' · ')
}
function itemsLine(r: ClaudeSectionRow) {
  if (!r.items.length) return 'None found'
  return [r.fresh && `${r.fresh} new`, r.exists && `${r.exists} already there`, r.items.length - r.fresh - r.exists > 0 && `${r.items.length - r.fresh - r.exists} skipped`].filter(Boolean).join(', ')
}
</script>

<template>
  <SettingsAddDialog
    :close-label="tt('Back to import sources')"
    :title="tt('Import from Claude Code')"
    :busy="run.phase === 'running'"
    @close="$emit('back')"
  >
    <SettingsImportRun
      :run="run"
      :scanning="scanning ? tt('Looking through Claude Code\'s folder…') : undefined"
      :error="error"
      :empty="scan && !scan.found ? tt('No Claude Code folder at {0} on this computer.', [scan.claudeDir]) : undefined"
      @cancel="cancel"
      @again="again"
    >
      <template v-if="scan">
        <p class="set-sub">
          {{ tt('Copies what you choose from {0} to your server. Claude Code\'s own files stay as they are.', [scan.claudeDir]) }}
        </p>
        <p
          v-if="!scan.connected"
          class="m-0 mb-3 text-[12px] text-error"
        >
          {{ tt('This client is not connected to a harness server, so there is nowhere to import to.') }}
        </p>
        <p
          v-else-if="!scan.serverChecked"
          class="m-0 mb-3 text-[12px] text-muted"
        >
          {{ tt('The server did not answer, so some items marked new may already be there.') }}
        </p>

        <h3 class="m-0 mb-1 text-[13px] font-semibold text-strong">
          {{ tt('Config') }}
        </h3>
        <div
          v-for="r in rows"
          :key="r.key"
          class="flex items-center justify-between gap-4 py-1.5 text-[12.5px]"
        >
          <SettingsCheckSwitch
            :checked="selection.sections.has(r.key)"
            :label="r.label"
            :disabled="!r.selectable"
            @toggle="selection.sections = toggled(selection.sections, r.key)"
          />
          <span class="truncate text-[11.5px] text-muted">{{ itemsLine(r) }}</span>
        </div>
        <div
          v-if="manual.length"
          class="flex items-start justify-between gap-4 py-1.5 text-[12.5px]"
        >
          <span class="text-muted">{{ tt('Set up by hand') }}</span>
          <span class="text-right text-[11.5px] text-muted">{{ tt('{0}: not imported', [manual.map(i => i.name).join(', ')]) }}</span>
        </div>

        <SettingsImportSelection
          class="mt-4 mb-2"
          :title="tt('Sessions')"
          :all="allState === 'all'"
          :disabled="!visible.length"
          @toggle="selectAll"
        />
        <template v-if="scan.projects.length">
          <UiInput
            v-model="query"
            size="regular"
            :placeholder="tt('Search projects')"
            :aria-label="tt('Search projects')"
            class="mb-2 w-full bg-default"
          />
          <VList
            v-if="visible.length"
            v-slot="{ item: p }"
            :data="visible"
            :item-size="44"
            class="border border-line"
            :style="{ height: '280px' }"
          >
            <div
              :key="p.folder"
              class="flex h-11 items-center gap-2 px-2.5 text-[12.5px]"
            >
              <SettingsCheckSwitch
                :checked="selection.projects.has(p.path)"
                :label="p.path"
                :disabled="newSessions(p).length === 0"
                class="min-w-0 flex-1"
                :description="projectLine(p)"
                @toggle="selection.projects = toggled(selection.projects, p.path)"
              />
            </div>
          </VList>
          <p
            v-else
            class="m-0 py-2 text-[12px] text-muted"
          >
            {{ tt('Nothing matches.') }}
          </p>
        </template>
        <p
          v-else
          class="m-0 py-2 text-[12px] text-muted"
        >
          {{ tt('No sessions found.') }}
        </p>

        <SettingsImportActions
          v-model:force="selection.force"
          v-model:secrets="selection.includeSecrets"
          class="mt-4"
          :overwrite-description="tt('Replace config already on your server. Sessions are never duplicated either way.')"
          :secrets-description="tt('Uploads env values in settings that look like API keys or tokens to your server, and stores MCP server secrets on this device. Off keeps them out.')"
          :secrets-disabled="!secretsMatter"
          :summary="totalLine"
          :ready="ready"
          @start="start"
        />
      </template>
    </SettingsImportRun>
  </SettingsAddDialog>
</template>
