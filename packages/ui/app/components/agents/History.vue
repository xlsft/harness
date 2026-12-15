<script setup lang="ts">
import { shallowRef, watch } from 'vue'
import type { SubagentTranscriptItem } from '~/gen/harness/agent/v1/subagents_pb'
import { errorText } from '~/lib/error'
import type { SubagentVM } from '~/lib/session/types'

const props = defineProps<{
  sessionId: string
  agent: Pick<SubagentVM, 'id' | 'toolCalls' | 'state'>
}>()
const store = useTasksStore()
const items = shallowRef<SubagentTranscriptItem[]>([])
const error = shallowRef('')

// Each refresh supersedes its predecessor, even when both belong to the same agent.
watch([
  () => props.sessionId,
  () => props.agent.id,
  () => props.agent.toolCalls,
  () => props.agent.state
], async ([session, id], [previousSession, previousId], onCleanup) => {
  let current = true
  onCleanup(() => {
    current = false
  })
  if (session !== previousSession || id !== previousId) items.value = []
  error.value = ''
  try {
    const result = await store.subagentTranscript(session, id)
    if (current) items.value = result
  } catch (cause) {
    if (current) error.value = errorText(cause)
  }
}, { immediate: true })
</script>

<template>
  <AgentsTranscript
    :items="items"
    :error="error"
  />
</template>
