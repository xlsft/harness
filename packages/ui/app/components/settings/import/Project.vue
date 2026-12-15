<script setup lang="ts">
import { useImportScan } from '~/composables/forms/useImportScan'
// Settings > Import > A folder. The same import as the offer on opening a folder, for any folder and at any time, also after
// the offer was dismissed. Scanning writes nothing; what is brought stays in the folder.
import { comingOver, kindLabel, type ProjectImportItem, type ProjectImportReport, type ProjectImportScan } from '~/lib/import/project'

defineEmits<{ back: [] }>()

const importsStore = useImportsStore()
const path = ref('')
const force = ref(false)
const { scan, report, busy, error, refresh } = useImportScan<string, ProjectImportScan, ProjectImportReport>(
  () => path.value.trim(), folder => importsStore.scanProject(folder)
)

const rows = computed<ProjectImportItem[]>(() => report.value?.items ?? scan.value?.items ?? [])
const toBring = computed(() => comingOver(scan.value?.items ?? []).length)
const canRun = computed(() => !!scan.value && rows.value.length > 0 && (toBring.value > 0 || force.value))

const STATUS_WORD: Record<ProjectImportItem['status'], string> = { new: 'new', exists: 'already there', skipped: 'left out', imported: 'imported', error: 'failed' }

function run() {
  if (canRun.value) void refresh(folder => importsStore.runProject(folder, force.value))
}
</script>

<template>
  <button
    type="button"
    class="mb-3 flex items-center gap-1.5 text-[12px] text-muted hover:text-strong"
    @click="$emit('back')"
  >
    <UiIcon
      name="arrow-left"
      :size="13"
    />
    {{ tt('Import') }}
  </button>
  <h2 class="set-h">
    {{ tt('A folder\'s Claude Code files') }}
  </h2>
  <p class="set-sub">
    {{ tt('Brings CLAUDE.md into AGENTS.md, and what is under .claude into .harness, so that it is read. The originals stay as they are. Hooks and allow rules apply only once you trust the folder; local settings wait for that.') }}
  </p>
  <SettingsImportFolder
    v-model="path"
    :busy="busy"
    :show-recent="!scan"
    @look="refresh()"
  />
  <p
    v-if="error"
    role="alert"
    class="m-0 mb-3 text-[12px] text-error"
  >
    {{ error }}
  </p>
  <template v-if="scan">
    <p
      v-if="!rows.length"
      class="set-sub"
    >
      {{ tt('No Claude Code files in {0}.', [scan.root]) }}
    </p>
    <template v-else>
      <p class="m-0 mb-2 truncate text-[11.5px] text-muted">
        {{ tt('Into {0}', [scan.root]) }}
      </p>
      <div
        v-for="i in rows"
        :key="i.source"
        class="py-1 text-[12.5px]"
      >
        <div class="flex items-baseline justify-between gap-4">
          <span class="min-w-0 truncate text-strong">{{ kindLabel(i.kind) }}: {{ i.source }} → {{ i.target }}</span>
          <span
            class="shrink-0 text-[11.5px]"
            :class="i.status === 'error' ? 'text-error' : 'text-muted'"
          >{{ STATUS_WORD[i.status] }}</span>
        </div>
        <p
          v-if="i.note"
          class="m-0 text-[11.5px] text-muted"
        >
          {{ i.note }}
        </p>
      </div>
      <UiSettingsRow
        class="mt-4"
        :label="tt('Replace what differs')"
        :description="tt('An earlier import, or a file already in .harness. Off, those stay as they are.')"
      >
        <UiToggle
          v-model="force"
          :label="tt('Replace what differs')"
        />
      </UiSettingsRow>
      <UiButton
        variant="primary"
        size="sm"
        class="mt-3"
        :disabled="busy || !canRun"
        @click="run"
      >
        {{ tt('Import') }}
      </UiButton>
    </template>
  </template>
</template>
