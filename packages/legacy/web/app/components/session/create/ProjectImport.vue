<script setup lang="ts">
import { shallowRef } from 'vue'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { comingOver, kindLabel, offerSummary, type ProjectImportItem, type ProjectImportReport, type ProjectImportScan } from '~/lib/import/project'

const props = defineProps<{ cwd: string }>()

const store = useImportsStore()
const scan = shallowRef<ProjectImportScan>()
const report = shallowRef<ProjectImportReport>()
const open = ref<boolean>(false)

const { pending: busy, error, submit: accept } = useFormSubmission(async () => {
  if (!scan.value) return
  report.value = await store.runProject(props.cwd)
  scan.value = undefined
})

async function dismiss() {
  if (!scan.value || busy.value) return
  scan.value = undefined
  try {
    await store.dismissProjectImport({ path: props.cwd, dismissed: true })
  } catch {
    // The folder can offer the import again if the device could not remember the dismissal.
  }
}

const list = computed<ProjectImportItem[]>(() => comingOver(scan.value?.items ?? []))
const needsTrust = computed<boolean>(() => list.value.some(item => item.needsTrust))
const summary = computed<string>(() => {
  if (!report.value) return ''
  const { errors, imported } = report.value
  if (errors) return `${errors} could not be imported. Settings > Import shows which.`
  return `Imported ${imported} into .harness and AGENTS.md.`
})

// Create mounts one offer per folder. A late scan or report stays with its original folder.
onMounted(async () => {
  try {
    const found = await store.scanProject(props.cwd)
    if (found.offer) scan.value = found
  } catch {
    // Older clients and folders that have gone away have no offer.
  }
})
</script>

<template>
  <div
    v-if="scan || report"
    class="w-full max-w-[440px] border border-default px-3 py-2 text-[12px] text-muted"
    :role="error || report?.errors ? 'alert' : undefined"
  >
    <template v-if="scan">
      <div class="flex items-center gap-2">
        <span class="min-w-0 flex-1">
          {{ tt('This folder has Claude Code files, which aren\'t read.') }}
          <button
            type="button"
            class="inline text-left underline"
            :aria-expanded="open"
            @click="open = !open"
          >{{ offerSummary(scan.items) }}</button>
        </span>
        <UiButton
          size="xs"
          :disabled="busy"
          @click="accept"
        >
          {{ tt('Import') }}
        </UiButton>
        <UiIconButton
          icon="close"
          :label="tt('Dismiss')"
          :disabled="busy"
          @click="dismiss"
        />
      </div>
      <ul
        v-if="open"
        class="m-0 mt-2 list-none space-y-0.5 p-0"
      >
        <li
          v-for="i in list"
          :key="i.source"
          class="truncate"
          :title="i.note || undefined"
        >
          {{ kindLabel(i.kind) }}: {{ i.source }} → {{ i.target }}
        </li>
      </ul>
      <p
        v-if="open && needsTrust"
        class="m-0 mt-2"
      >
        {{ tt('This includes hooks or allow rules. They apply only once you trust this folder.') }}
      </p>
    </template>
    <template v-else>
      {{ summary }}
    </template>
  </div>
</template>
