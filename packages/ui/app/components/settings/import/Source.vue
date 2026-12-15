<script setup lang="ts">
import { useImportScan } from '~/composables/forms/useImportScan'

// Settings > Import > a tool: the one screen for every source of the client's import engine. Scan (on opening, or once
// a folder is chosen), choose, run with progress and Cancel, then the report. What each item is, where it goes and
// whether it is already there comes from the client; overwriting and secrets are explicit switches.
import {
  chosenIds,
  choosable,
  defaultChoice,
  secretsMatter,
  sourceSections,
  toggleSection,
  type ImportSourceInfo,
  type SourceItem,
  type SourceSection
} from '~/lib/import/sources'
import { useImportRun } from '~/composables/forms/useImportRun'

const importsStore = useImportsStore()
const props = defineProps<{ source: ImportSourceInfo }>()
defineEmits<{ back: [] }>()

// A source with both levels starts on this computer; a folder-only one asks for the folder first.
const levels = [
  { value: 'user', label: tt('This computer') },
  { value: 'folder', label: tt('A folder') }
] as const
const level = ref<'user' | 'folder'>(props.source.userLevel ? 'user' : 'folder')
const folder = ref('')
const target = () => level.value === 'folder' ? folder.value.trim() : undefined
const { scan, busy: scanning, error, refresh: load } = useImportScan(target, (path) => {
  if (!importsStore.connected) throw new Error('not connected to the client')
  return importsStore.scan(props.source.id, path)
})
const picked = ref<Set<string>>(new Set())
const force = ref(false)
const secrets = ref(false)

watch(scan, (preview) => {
  picked.value = defaultChoice(preview?.items ?? [])
}, { flush: 'sync' })

onMounted(() => {
  if (level.value === 'user') void load()
})

function setLevel(l: 'user' | 'folder') {
  level.value = l
  if (l === 'user') void load()
}

const sections = computed(() => sourceSections(scan.value?.items ?? []))
const ids = computed(() => chosenIds(scan.value?.items ?? [], picked.value, force.value))
const anySecrets = computed(() => (scan.value?.items ?? []).some(i => i.hasSecrets))
const secretsChosen = computed(() => secretsMatter(scan.value?.items ?? [], picked.value))
const STATUS_WORD: Record<SourceItem['status'], string> = {
  new: tt('new'),
  exists: tt('already there'),
  skipped: tt('left out'),
  manual: tt('set up by hand'),
  imported: tt('imported'),
  queued: tt('waiting'),
  error: tt('failed')
}

function toggle(i: SourceItem) {
  const next = new Set(picked.value)
  if (!next.delete(i.id)) next.add(i.id)
  picked.value = next
}
function toggleAll(s: SourceSection) {
  picked.value = toggleSection(s, picked.value, force.value)
}
function allPicked(s: SourceSection) {
  const list = s.items.filter(i => choosable(i, force.value))
  return list.length > 0 && list.every(i => picked.value.has(i.id))
}

const { run, start, cancel, reset } = useImportRun(
  () => importsStore.connected && !!scan.value && ids.value.length > 0,
  handlers => importsStore.run({
    sourceId: props.source.id,
    folder: target(),
    itemIds: ids.value,
    includeSecrets: secrets.value,
    force: force.value
  }, handlers)
)

function again() {
  reset()
  force.value = false
  secrets.value = false
  void load()
}
</script>

<template>
  <div class="mb-1 flex items-center gap-2">
    <UiIconButton
      icon="arrow-left"
      :size="24"
      :icon-size="13"
      :label="tt('Back to import sources')"
      :disabled="run.phase === 'running'"
      @click="$emit('back')"
    />
    <h2 class="set-h">
      {{ tt('Import from {0}', [source.name]) }}
    </h2>
  </div>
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

  <p
    v-if="scanning"
    class="set-sub"
  >
    {{ tt('Looking…') }}
  </p>
  <p
    v-else-if="error"
    role="alert"
    class="set-sub text-error"
  >
    {{ error }}
  </p>

  <SettingsImportRun
    v-else-if="run.phase !== 'idle'"
    :run="run"
    :statuses="STATUS_WORD"
    @cancel="cancel"
    @again="again"
  />

  <!-- The choice. -->
  <template v-else-if="scan">
    <p
      v-if="!scan.items.length"
      class="set-sub"
    >
      {{ scan.root ? tt('Nothing to import in {0}.', [scan.root]) : tt('Nothing to import on this computer.') }}
    </p>
    <template v-else>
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
        <div class="mb-1 flex items-center gap-2">
          <h3 class="m-0 flex-1 text-[13px] font-semibold text-strong">
            {{ s.label }}
          </h3>
          <UiButton
            size="xs"
            :disabled="!s.items.some(i => choosable(i, force))"
            @click="toggleAll(s)"
          >
            {{ allPicked(s) ? tt('Clear') : tt('Select all') }}
          </UiButton>
        </div>
        <div
          v-for="i in s.items"
          :key="i.id"
          class="py-1 text-[12.5px]"
        >
          <div class="flex items-baseline justify-between gap-4">
            <SettingsCheckSwitch
              :checked="picked.has(i.id) && choosable(i, force)"
              :label="i.name"
              :disabled="!choosable(i, force)"
              class="min-w-0 flex-1"
              @toggle="toggle(i)"
            >
              <span class="flex min-w-0 flex-col text-left">
                <span class="truncate text-strong">{{ i.name }}</span>
                <span class="truncate text-[11px] text-muted">{{ i.source }}<template v-if="i.target"> → {{ i.target }}</template></span>
              </span>
            </SettingsCheckSwitch>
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

      <UiSettingsRow
        :label="tt('Overwrite existing')"
        :description="tt('Replace what is already there with the same name. Off, it stays as it is.')"
      >
        <UiToggle
          v-model="force"
          :label="tt('Overwrite existing')"
        />
      </UiSettingsRow>
      <UiSettingsRow
        v-if="anySecrets"
        :label="tt('Include secrets')"
      >
        <template #description>
          <span
            class="set-desc"
            :class="secrets ? 'text-error' : ''"
          >{{ tt('Brings values that look like API keys or tokens. Off leaves them empty, to fill in later.') }}</span>
        </template>
        <UiToggle
          v-model="secrets"
          :label="tt('Include secrets')"
          :disabled="!secretsChosen"
        />
      </UiSettingsRow>
      <div class="set-row items-center">
        <span class="text-[12.5px] text-muted">{{ ids.length ? tt('{0} chosen', [ids.length]) : tt('Nothing chosen yet') }}</span>
        <UiButton
          size="sm"
          variant="primary"
          :disabled="!ids.length"
          @click="start"
        >
          {{ tt('Import') }}
        </UiButton>
      </div>
    </template>
  </template>
</template>
