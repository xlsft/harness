<script setup lang="ts">
import Dictation from '~/components/Dictation.vue'
import { useComposerDictation } from '~/composables/composer/useComposerDictation'

const props = defineProps<{ comment: string, editing: boolean }>()
const emit = defineEmits<{ save: [comment: string], cancel: [], remove: [] }>()
const comment = ref<string>(props.comment)
const { recording, elapsed, waveform, canRecord, methods: voice } = useComposerDictation(comment, save)
const field = useTemplateRef<{ focus: (options?: FocusOptions) => void }>('field')
const recorder = useTemplateRef<HTMLElement>('recorder')

function save(event?: KeyboardEvent) {
  if (event?.isComposing || !canRecord.value) return
  event?.preventDefault()
  emit('save', comment.value.trim())
}

watch(recording, (active) => {
  if (active) recorder.value?.focus({ preventScroll: true })
  else field.value?.focus({ preventScroll: true })
}, { flush: 'post' })
</script>

<template>
  <div
    v-if="recording"
    ref="recorder"
    role="dialog"
    tabindex="-1"
    class="shadow-lg outline-none"
    :aria-label="tt('Dictation')"
    @keydown.esc.stop.prevent="voice.stop('cancel')"
  >
    <Dictation
      variant="comment"
      :elapsed="elapsed"
      :waveform="waveform"
      @insert="voice.stop('insert')"
    >
      <UiIconButton
        icon="up"
        :label="tt('Save')"
        variant="primary"
        @click="voice.stop('send')"
      />
    </Dictation>
  </div>
  <div
    v-else
    role="dialog"
    :aria-label="tt('Add a comment')"
    class="flex min-h-11 min-w-0 items-center gap-1 border border-accented bg-surface px-2 shadow-lg focus-within:border-accent"
    @keydown.esc.stop.prevent="emit('cancel')"
  >
    <UiInput
      ref="field"
      v-model="comment"
      variant="plain"
      size="regular"
      class="min-w-0 flex-1 focus-within:ring-0!"
      :aria-label="tt('Optional comment')"
      :placeholder="tt('Optional comment')"
      @keydown.enter.exact="save"
    />
    <UiIconButton
      v-if="editing"
      icon="trash"
      class="text-bad"
      :label="tt('Delete')"
      @click="emit('remove')"
    />
    <UiIconButton
      :icon="canRecord ? 'mic' : 'loading'"
      :label="tt('Voice')"
      :disabled="!canRecord"
      :spin="!canRecord"
      @click="voice.start"
    />
    <UiIconButton
      icon="check"
      variant="primary"
      :label="tt('Save')"
      :disabled="!canRecord"
      @click="save()"
    />
  </div>
</template>
