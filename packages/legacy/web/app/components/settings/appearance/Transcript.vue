<script setup lang="ts">
import { createSessionState } from '~/lib/session/reducer'
import type { ToolItem } from '~/lib/session/types'
import { Scope } from '~/gen/harness/common/v1/scope_pb'
import { resolveViews, STYLE_VIEWS, type TranscriptView } from '~/stores/styles.store'
import { errorText } from '~/lib/error'
import { useSettingsRead } from '~/composables/settings/useSettingsRead'

const props = defineProps<{ server?: boolean }>()
const styles = useStylesStore()
const toast = useToast()
const state = ref<{ busy?: boolean, retry: number }>({ retry: 0 })
const { data, failure } = useSettingsRead(async () => {
  await styles.read()
  return true
}, undefined, computed<number>(() => state.value.retry))
const views = resolveViews()
const options: { value: string, label: string }[] = STYLE_VIEWS.map(value => ({ value, label: views[value] }))
if (!props.server) options.unshift({ value: '', label: tt('Use server default') })

async function save(value: string) {
  if (state.value.busy) return
  state.value.busy = true
  try {
    await styles.saveDefault(scope.value, 'transcriptView', value || undefined)
  } catch (cause) {
    toast.add({ title: tt('Could not save changes'), description: errorText(cause), color: 'error' })
  } finally {
    state.value.busy = undefined
  }
}

const scope = computed<Scope>(() => props.server ? Scope.ORG : Scope.USER)
const selected = computed<TranscriptView | undefined>(() => STYLE_VIEWS.find(view => view === styles.preference(scope.value, 'transcriptView')))
const preview = computed<TranscriptView>(() => selected.value
  ?? STYLE_VIEWS.find(view => view === styles.preference(Scope.ORG, 'transcriptView'))
  ?? 'normal')

function createCommand(id: string, command: string, output: string): ToolItem {
  return {
    kind: 'tool', id, name: 'Bash', input: { command }, status: 'ok', output,
    summary: '', result: null, resultSummary: '', durationMs: 120, startedAt: 1, messageId: id, grouped: false
  }
}

const session = createSessionState('transcript-preview')
session.items.push(
  { kind: 'user', id: 'question', text: tt('Which branch am I on? Any local changes?'), attachments: [] },
  createCommand('branch', 'git branch --show-current', 'main'),
  {
    kind: 'assistant', id: 'thought', model: '', streaming: false, toolUseIds: ['status'],
    blocks: [{ type: 'thinking', text: tt('I’ll check for uncommitted changes on this branch.') }]
  },
  createCommand('status', 'git status --short', ' M README.md'),
  {
    kind: 'assistant', id: 'answer', model: '', streaming: false, toolUseIds: [],
    blocks: [{ type: 'text', text: tt('You’re on main. README.md has uncommitted changes.') }]
  }
)
</script>

<template>
  <UiNotice
    v-if="failure"
    variant="error"
  >
    {{ failure }}
    <UiButton @click="state.retry++">
      {{ tt('Retry') }}
    </UiButton>
  </UiNotice>
  <SettingsLoader v-else-if="!data" />
  <template v-else>
    <UiSettingsSelect
      :label="tt('Transcript view')"
      :description="tt('Choose how much reasoning and tool activity to show in chats.')"
      :model-value="selected ?? (server ? 'normal' : '')"
      :options="options"
      :disabled="state.busy"
      @update:model-value="save"
    />
    <TranscriptFrame
      :key="preview"
      :session="session"
      :view="preview"
      :aria-label="tt('Transcript preview ({0})', [views[preview]])"
      class="mt-2 rounded-box border border-line"
      preview
    />
  </template>
</template>
