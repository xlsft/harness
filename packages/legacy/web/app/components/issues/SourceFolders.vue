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
    <div class="flex flex-wrap items-center justify-between gap-2">
      <h3 class="m-0 text-xs font-medium text-strong">
        {{ tt('Source folders') }}
      </h3>
      <UiButton
        size="md"
        @click="browse"
      >
        <UiIcon
          name="plus"
          :size="14"
        />
        {{ tt('Add folder') }}
      </UiButton>
    </div>
    <p class="set-desc">
      {{ tt('Folder links stay on this device. Removing a link keeps your files and chats.') }}
    </p>
    <div
      v-if="!folders.length"
      class="set-tile flex flex-col items-center gap-2 p-5 text-xs text-muted"
    >
      <UiIcon
        name="folder"
        :size="20"
      />
      {{ tt('No folders added yet.') }}
    </div>
    <div
      v-for="path in folders"
      :key="path"
      class="set-tile flex min-w-0 items-center gap-3 py-2 pr-2 pl-4"
    >
      <UiIcon
        name="folder"
        class="shrink-0 text-muted"
      />
      <span
        class="min-w-0 flex-1 truncate text-xs text-strong"
        :title="path"
      >{{ path }}</span>
      <UiIconButton
        icon="close"
        :label="tt('Remove {0} from project', [path])"
        @click="folders = folders.filter(item => item !== path)"
      />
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
