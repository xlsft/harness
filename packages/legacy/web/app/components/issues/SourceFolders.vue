<script setup lang="ts">
import { useFolderPicker } from '~/composables/platform/useFolderPicker'
import { errorText } from '~/lib/error'

const folders = defineModel<string[]>({ required: true })
const failure = ref('')
const { pick, browsing } = useFolderPicker(() => folders.value.at(-1), add)

function add(path: string) {
  failure.value = ''
  if (folders.value.includes(path)) {
    failure.value = tt('This folder is already in the project.')
    return
  }
  folders.value = [...folders.value, path]
}

async function browse() {
  failure.value = ''
  try {
    await pick()
  } catch (cause) {
    failure.value = errorText(cause)
  }
}
</script>

<template>
  <div class="flex min-w-0 flex-col gap-2">
    <h3 class="m-0 text-[12.5px] font-medium text-strong">
      {{ tt('Source folders') }}
    </h3>
    <div class="max-h-[40vh] overflow-y-auto rounded-box border border-line bg-surface">
      <div
        v-for="path in folders"
        :key="path"
        class="flex items-center gap-2 border-b border-line px-3 py-2"
      >
        <UiIcon name="folder" />
        <span
          class="min-w-0 flex-1 truncate text-xs text-toned"
          :title="path"
        >{{ path }}</span>
        <UiIconButton
          icon="close"
          :size="24"
          :label="tt('Remove {0} from project', [path])"
          @click="folders = folders.filter(item => item !== path)"
        />
      </div>
      <div
        class="flex flex-col items-center gap-2 px-3 py-3"
        :class="!folders.length && 'py-6'"
      >
        <span class="text-xs text-muted">{{ tt('Add a folder on this computer') }}</span>
        <UiButton
          size="md"
          @click="browse"
        >
          <UiIcon
            name="plus"
            :size="13"
          />
          {{ tt('Add folder') }}
        </UiButton>
      </div>
    </div>
    <UiNotice
      v-if="failure"
      variant="error"
    >
      {{ failure }}
    </UiNotice>
    <EnvironmentDirectoryPicker
      v-model:open="browsing"
      :start="folders.at(-1) ?? ''"
      @pick="add"
    />
  </div>
</template>
