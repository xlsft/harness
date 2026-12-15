<script setup lang="ts">
import { useSentFilePreview } from '~/composables/files/useSentFilePreview'
import type { SessionState } from '~/lib/session/types'
import type { PanelControls } from '~~/modules/ui/types'

const props = defineProps<{ session: SessionState, controls?: PanelControls }>()
const { file, content, failed, save } = useSentFilePreview(() => props.session)
</script>

<template>
  <UiPanel
    :label="tt('File')"
    :controls="controls"
    :title="file?.name ?? tt('File')"
  >
    <template #actions>
      <UiIconButton
        v-if="file"
        :size="30"
        icon="download"
        :label="tt('Download')"
        @click="save"
      />
    </template>
    <p
      v-if="content?.changed"
      class="m-0 border-b border-line px-3.5 py-1.5 text-[12px] text-muted"
    >
      {{ tt('The file changed after it was sent; this is how it is now.') }}
    </p>

    <div
      v-if="!file || failed"
      class="flex flex-1 items-center justify-center p-6 text-center text-[12.5px] text-muted"
    >
      {{ failed || tt('No file open') }}
    </div>
    <div
      v-else-if="!content"
      class="flex flex-1 items-center justify-center text-[12.5px] text-muted"
    >
      {{ tt('Loading') }}
    </div>
    <div
      v-else-if="file.kind === 'image' || file.kind === 'svg'"
      class="flex min-h-0 flex-1 items-start justify-center overflow-auto p-4"
    >
      <img
        v-if="content.url"
        :src="content.url"
        :alt="file.name"
        class="max-w-full"
      >
    </div>
    <iframe
      v-else-if="file.kind === 'pdf' && content.url"
      :src="content.url"
      :title="file.name"
      class="min-h-0 w-full flex-1 border-0"
    />
    <iframe
      v-else-if="file.kind === 'html'"
      :srcdoc="content.srcdoc"
      :title="file.name"
      sandbox="allow-scripts"
      class="min-h-0 w-full flex-1 border-0"
    />
    <div
      v-else-if="file.kind === 'markdown'"
      class="min-h-0 flex-1 overflow-auto px-4 py-3"
    >
      <MarkdownBlock :text="content.text ?? ''" />
    </div>
    <div
      v-else
      class="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center text-[12.5px] text-muted"
    >
      {{ tt('This type of file cannot be shown here.') }}
      <UiButton @click="save">
        {{ tt('Download') }}
      </UiButton>
    </div>
  </UiPanel>
</template>
