<script setup lang="ts">
import type { DemoSkillReviewItem } from '~/lib/session/types'

const props = defineProps<{ item: DemoSkillReviewItem, sessionId: string }>()
const device = useDeviceStore()

const form = ref<{ content: string, scope: string, note: string }>({
  content: props.item.content,
  scope: props.item.paths[props.item.scope] ? props.item.scope : props.item.scope === 'project' ? 'personal' : 'project',
  note: ''
})
const scope = computed<DemoSkillReviewItem['scope']>(() => form.value.scope === 'personal' ? 'personal' : 'project')
const scopes = computed(() => (['project', 'personal'] as const).filter(s => props.item.paths[s]).map(s => ({
  value: s,
  label: s === 'project' ? tt('This project') : tt('My skills')
})))

function answer(save: boolean) {
  return device.respondToDemoSkillReview(props.sessionId, props.item.id, { ...form.value, scope: scope.value, save })
}

const summary = computed<string>(() => {
  switch (props.item.state) {
    case 'saved': return tt('Skill {0} saved to {1}', [props.item.name, props.item.paths[props.item.scope] || props.item.scope])
    case 'discarded': return tt('Skill {0} discarded', [props.item.name])
    default: return tt('Skill {0} was not reviewed', [props.item.name])
  }
})
</script>

<template>
  <TranscriptRequestDevice
    :session-id="sessionId"
    :pending="item.state === 'pending'"
    icon="page"
    :title="tt('Save this skill from your demo?')"
    :summary="summary"
    :summary-class="item.state === 'saved' ? 'text-ok' : 'text-muted'"
    :confirm-label="tt('Save skill')"
    :decline-label="tt('Discard')"
    :disabled="!form.content.trim() || !scopes.length"
    :answer="answer"
  >
    <template #header>
      <span class="truncate text-muted">{{ item.name }}</span>
    </template>
    <template #default="{ disabled }">
      <span class="text-toned">{{ tt('Check the steps and fix anything the agent got wrong. Nothing is written until you save.') }}</span>
      <UiTextarea
        v-model="form.content"
        :aria-label="tt('Skill')"
        :disabled="disabled"
        spellcheck="false"
        rows="14"
        class="min-h-40"
      />
      <div
        v-if="scopes.length"
        class="flex flex-wrap items-center gap-2"
      >
        <span class="text-muted">{{ tt('Save to') }}</span>
        <UiSelect
          v-model="form.scope"
          :options="scopes"
          :aria-label="tt('Save to')"
          :disabled="disabled"
          class="min-w-[180px]"
        />
        <span class="min-w-0 truncate text-[11.5px] text-muted">{{ item.paths[scope] }}</span>
      </div>
      <UiInput
        v-model="form.note"
        size="regular"
        :placeholder="tt('Note for the agent (optional)')"
        :aria-label="tt('Note for the agent')"
        :disabled="disabled"
      />
    </template>
  </TranscriptRequestDevice>
</template>
