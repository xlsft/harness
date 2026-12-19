<script setup lang="ts">
import { toggled, type ImportHandle } from '~/lib/import/types'
import { useImportForm } from '~/composables/forms/useImportForm'

import {
  chosenIds,
  choosable,
  defaultChoice,
  secretsMatter,
  sourceSections,
  toggleSection,
  type ImportSourceInfo,
  type SourceItem,
  type SourceRunRequest,
  type SourceScan
} from '~/lib/import/sources'

type SourceSelection = Pick<SourceRunRequest, 'force' | 'includeSecrets'> & { picked: Set<string> }

const props = defineProps<{ source: ImportSourceInfo }>()
defineEmits<{ back: [] }>()

// A source with both levels starts on this computer; a folder-only one asks for the folder first.
const levels = [
  { value: 'user', label: tt('This computer') },
  { value: 'folder', label: tt('A folder') }
] as const
const level = ref<'user' | 'folder'>(props.source.userLevel ? 'user' : 'folder')
const folder = ref<string>('')
const target = () => level.value === 'folder' ? folder.value.trim() : undefined
const { selection, ready, scan, scanning, error, load, run, start, cancel, again } = useImportForm<SourceScan, SourceSelection>({
  createSelection: () => ({ picked: new Set(), force: false, includeSecrets: false }),
  target,
  read: (imports, folder) => imports.scan(props.source.id, folder),
  ready: (): boolean => ids.value.length > 0,
  execute: (imports, handlers): ImportHandle => imports.run({
    sourceId: props.source.id,
    folder: target(),
    itemIds: ids.value,
    includeSecrets: secretsChosen.value && selection.value.includeSecrets,
    force: selection.value.force
  }, handlers)
})

watch(scan, (preview) => {
  selection.value.includeSecrets = false
  selection.value.picked = defaultChoice(preview?.items ?? [])
}, { flush: 'sync' })

function setLevel(l: 'user' | 'folder') {
  level.value = l
  if (l === 'user') void load()
}

const sections = computed(() => sourceSections(scan.value?.items ?? []).map((section) => {
  const eligible = section.items.filter(item => choosable(item, selection.value.force))
  return { ...section, disabled: !eligible.length, all: !!eligible.length && eligible.every(item => selection.value.picked.has(item.id)) }
}))
const ids = computed<string[]>(() => chosenIds(scan.value?.items ?? [], selection.value.picked, selection.value.force))
const anySecrets = computed(() => (scan.value?.items ?? []).some(i => i.hasSecrets))
const secretsChosen = computed(() => secretsMatter(scan.value?.items ?? [], selection.value.picked))
watch(() => (scan.value?.items ?? []).filter(item => item.hasSecrets && selection.value.picked.has(item.id)), (items, previous) => {
  if (items.length !== previous.length || items.some((item, index) => item.id !== previous[index]?.id)) selection.value.includeSecrets = false
}, { flush: 'sync' })
const empty = computed<string | undefined>(() => {
  if (!scan.value || scan.value.items.length) return
  return scan.value.root ? tt('Nothing to import in {0}.', [scan.value.root]) : tt('Nothing to import on this computer.')
})
const STATUS_WORD: Record<SourceItem['status'], string> = {
  new: tt('new'),
  exists: tt('already there'),
  skipped: tt('left out'),
  manual: tt('set up by hand'),
  imported: tt('imported'),
  queued: tt('waiting'),
  error: tt('failed')
}
</script>

<template>
  <SettingsAddDialog
    :close-label="tt('Back to import sources')"
    :title="tt('Import from {0}', [source.name])"
    :busy="run.phase === 'running'"
    @close="$emit('back')"
  >
    <p class="set-sub">
      {{ source.description }}
    </p>

    <UiTabs
      v-if="source.userLevel && source.folderLevel && run.phase === 'idle'"
      :model-value="level"
      :label="source.name"
      :tabs="levels"
      class="mb-3"
      @update:model-value="setLevel"
    />

    <SettingsImportFolder
      v-if="level === 'folder' && run.phase === 'idle'"
      v-model="folder"
      :busy="scanning"
      :show-recent="!scan"
      @look="load()"
    />

    <SettingsImportRun
      :run="run"
      :scanning="scanning ? tt('Looking…') : undefined"
      :error="error"
      :empty="empty"
      :statuses="STATUS_WORD"
      @cancel="cancel"
      @again="again"
    >
      <template v-if="scan">
        <p
          v-if="scan.root"
          class="m-0 mb-2 truncate text-[11.5px] text-muted"
        >
          {{ tt('Into {0}', [scan.root]) }}
        </p>
        <p
          v-if="!scan.root && !scan.serverChecked && scan.connected"
          class="m-0 mb-3 text-[12px] text-muted"
        >
          {{ tt('The server did not answer, so some items marked new may already be there.') }}
        </p>
        <section
          v-for="s in sections"
          :key="s.key"
          :aria-label="s.label"
          class="mb-4"
        >
          <SettingsImportSelection
            class="mb-1"
            :title="s.label"
            :all="s.all"
            :disabled="s.disabled"
            @toggle="selection.picked = toggleSection(s, selection.picked, selection.force)"
          />
          <div
            v-for="i in s.items"
            :key="i.id"
            class="py-1 text-[12.5px]"
          >
            <div class="flex items-baseline justify-between gap-4">
              <SettingsCheckSwitch
                :checked="selection.picked.has(i.id) && choosable(i, selection.force)"
                :label="i.name"
                :disabled="!choosable(i, selection.force)"
                class="min-w-0 flex-1"
                :description="i.target ? `${i.source} → ${i.target}` : i.source"
                @toggle="selection.picked = toggled(selection.picked, i.id)"
              />
              <span
                class="shrink-0 text-[11.5px]"
                :class="i.status === 'error' ? 'text-error' : 'text-muted'"
              >{{ STATUS_WORD[i.status] }}</span>
            </div>
            <p
              v-if="i.note"
              class="m-0 pl-6 text-[11.5px] text-muted"
            >
              {{ i.note }}
            </p>
          </div>
        </section>

        <SettingsImportActions
          v-model:force="selection.force"
          v-model:secrets="selection.includeSecrets"
          :overwrite-description="tt('Replace what is already there with the same name. Off, it stays as it is.')"
          :secrets-description="anySecrets ? tt('Brings values that look like API keys or tokens. Off leaves them empty, to fill in later.') : undefined"
          :secrets-disabled="!secretsChosen"
          :summary="ids.length ? tt('{0} chosen', [ids.length]) : tt('Nothing chosen yet')"
          :ready="ready"
          @start="start"
        />
      </template>
    </SettingsImportRun>
  </SettingsAddDialog>
</template>
