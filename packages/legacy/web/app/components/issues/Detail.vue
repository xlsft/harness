<script setup lang="ts">
import { useIssueDetail } from '~/composables/issues/useIssueDetail'
import { timeAgo } from '~/lib/library/types'
import { CardOutputStatus, externalNote, outputNote, PRIORITIES, relationLabel, RELATIONS, type ProjectScope } from '~/lib/issues/types'

const props = defineProps<{ id: string, projectScope: ProjectScope }>()
const emit = defineEmits<{ close: [], changed: [] }>()
const {
  ready, state, board, detail, members, card, canEdit, comment, relation, relKind, actions, deleting, linkedSessions, confirmingComment, removingComment
} = useIssueDetail(props.id, { changed: () => emit('changed'), close: () => emit('close') })

const dueDate = computed(() => card.value?.dueAt.slice(0, 10) ?? '')
const stageOptions = computed(() => (board.value?.stages ?? []).map(s => ({ value: s.id, label: s.name })))
const priorityOptions = PRIORITIES.map(p => ({ value: String(p.value), label: p.label }))
const relationOptions = RELATIONS.map(r => ({ value: String(r.value), label: r.label }))
await ready
</script>

<template>
  <aside
    :aria-label="tt('Issue')"
    class="fixed inset-y-0 right-0 z-30 flex w-[480px] max-w-full flex-col gap-3 overflow-y-auto border-l border-line bg-default p-5"
  >
    <div class="flex items-center gap-2">
      <span class="text-[12px] text-muted select-all">{{ card?.key }}</span>
      <AppExternalLink
        v-if="card?.external?.url"
        as="button"
        class="text-[12px] text-accent hover:underline"
        :href="card.external.url"
      >
        {{ tt('Open in the tracker') }}
      </AppExternalLink>
      <span class="flex-1" />
      <UiButton
        size="sm"
        variant="ghost"
        @click="emit('close')"
      >
        {{ tt('Close') }}
      </UiButton>
    </div>
    <UiNotice
      v-if="state.error"
      variant="error"
    >
      {{ state.error }}
    </UiNotice>
    <template v-if="card">
      <UiInput
        :model-value="card.title"
        :aria-label="tt('Title')"
        :readonly="!canEdit"
        size="md"
        class="font-medium"
        @change="actions.save({ title: ($event.target as HTMLInputElement).value })"
      />
      <p
        v-if="externalNote(card)"
        class="m-0 text-[12px] text-bad"
      >
        {{ externalNote(card) }}
      </p>
      <p
        v-if="outputNote(card).text"
        role="status"
        class="m-0 flex items-center gap-2 text-[12px]"
        :class="outputNote(card).bad ? 'text-bad' : 'text-muted'"
      >
        {{ outputNote(card).text }}
        <UiButton
          v-if="card.output?.status === CardOutputStatus.FAILED"
          size="sm"
          @click="actions.retryOutput"
        >
          {{ tt('Retry') }}
        </UiButton>
      </p>
      <div class="flex flex-wrap items-center gap-2 text-[12px] text-toned">
        <div class="w-[150px] shrink-0">
          <UiSelect
            :model-value="card.stageId"
            :options="stageOptions"
            :aria-label="tt('Stage')"
            :disabled="!canEdit"
            @update:model-value="actions.move(String($event))"
          />
        </div>
        <div class="w-[110px] shrink-0">
          <UiSelect
            :model-value="String(card.priority)"
            :options="priorityOptions"
            :aria-label="tt('Priority')"
            :disabled="!canEdit"
            @update:model-value="actions.save({ priority: Number($event) })"
          />
        </div>
        <label class="flex items-center gap-1.5">
          {{ tt('Due') }}
          <UiInput
            type="date"
            :model-value="dueDate"
            :readonly="!canEdit"
            @change="actions.save({ dueAt: ($event.target as HTMLInputElement).value ? new Date(($event.target as HTMLInputElement).value).toISOString() : '' })"
          />
        </label>
      </div>
      <UiInput
        :model-value="card.labels.join(', ')"
        :placeholder="tt('Labels, separated by commas')"
        :aria-label="tt('Labels')"
        :readonly="!canEdit"
        @change="actions.save({ labels: ($event.target as HTMLInputElement).value.split(',').map(s => s.trim()).filter(Boolean) })"
      />
      <div class="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
        <span>{{ tt('Assignees:') }}</span>
        <button
          v-for="m in members"
          :key="m.userId"
          type="button"
          class="border px-1.5 py-0.5"
          :class="card.assigneeIds.includes(m.userId) ? 'border-accent text-strong' : 'border-line text-toned'"
          :aria-pressed="card.assigneeIds.includes(m.userId)"
          :disabled="!canEdit"
          @click="actions.toggleAssignee(m.userId)"
        >
          {{ m.name || m.email }}
        </button>
        <span v-if="!members.length">{{ card.assigneeIds.join(', ') || tt('nobody yet') }}</span>
      </div>
      <UiTextarea
        :model-value="card.description"
        :placeholder="tt('Details')"
        :aria-label="tt('Details')"
        :readonly="!canEdit"
        rows="5"
        variant="plain"
        @change="actions.save({ description: ($event.target as HTMLTextAreaElement).value })"
      />

      <div
        v-if="detail?.issue"
        class="flex flex-col gap-1 border border-line p-2.5"
      >
        <h3 class="m-0 text-[12px] font-medium text-muted">
          {{ tt('Linked issue {0}, read now', [detail.issue.id]) }}
        </h3>
        <p class="m-0 text-[12.5px] text-strong">
          {{ detail.issue.title }}
        </p>
        <p
          v-for="f in detail.issue.fields"
          :key="f.name"
          class="m-0 text-[11.5px] text-toned"
        >
          {{ f.name }}: {{ f.value }}
        </p>
        <p class="m-0 whitespace-pre-wrap text-[12px] text-toned select-text">
          {{ detail.issue.description }}
        </p>
        <p
          v-for="(c, i) in detail.issue.comments"
          :key="i"
          class="m-0 whitespace-pre-wrap border-t border-line pt-1 text-[12px] text-toned select-text"
        >
          <b>{{ c.author }}</b> {{ c.text }}
        </p>
      </div>
      <p
        v-else-if="detail?.issueError"
        class="m-0 text-[12px] text-bad"
      >
        {{ tt('The linked issue could not be read: {0}', [detail.issueError]) }}
      </p>

      <div class="flex flex-wrap items-center gap-2 text-[12px] text-muted">
        <UiButton
          size="sm"
          variant="primary"
          @click="actions.startSession"
        >
          {{ tt('Start a session') }}
        </UiButton>
        <span v-if="card.branch">{{ tt('Branch {0}', [card.branch]) }}</span>
        <button
          v-for="session in linkedSessions"
          :key="session.id"
          type="button"
          class="text-accent hover:underline"
          @click="actions.openSession(session.id)"
        >
          {{ session.title }}
        </button>
        <AppExternalLink
          v-for="u in card.prUrls"
          :key="u"
          as="button"
          class="text-accent hover:underline"
          :href="u"
        >
          {{ u.split('/').slice(-2).join('/') }}
        </AppExternalLink>
      </div>

      <div class="flex flex-col gap-1.5">
        <h3 class="m-0 text-[12px] font-medium text-muted">
          {{ tt('Relations') }}
        </h3>
        <div
          v-for="r in card.relations"
          :key="`${r.kind}:${r.cardId}`"
          class="flex items-center gap-2 text-[12.5px] text-toned"
        >
          <span class="text-muted">{{ relationLabel(r.kind) }}</span>
          <span class="min-w-0 flex-1 truncate">{{ r.key }} {{ r.title }}</span>
          <button
            v-if="canEdit"
            type="button"
            class="text-muted hover:text-strong"
            :aria-label="tt('Remove {0}', [r.key])"
            @click="actions.unlink(r)"
          >
            ×
          </button>
        </div>
        <form
          v-if="canEdit"
          class="flex items-center gap-2"
          @submit.prevent="relation.submit"
        >
          <div class="w-[120px] shrink-0">
            <UiSelect
              v-model="relKind"
              :options="relationOptions"
              :aria-label="tt('Relation')"
            />
          </div>
          <UiInput
            v-model="relation.text"
            :placeholder="tt('Another issue, such as ABC-12')"
            :aria-label="tt('Other issue')"
            class="min-w-0 flex-1"
          />
          <UiButton
            size="sm"
            type="submit"
            :disabled="relation.pending || !relation.text.trim()"
          >
            {{ tt('Add') }}
          </UiButton>
        </form>
      </div>

      <div class="flex flex-col gap-1.5">
        <h3 class="m-0 text-[12px] font-medium text-muted">
          {{ tt('Comments') }}
        </h3>
        <div
          v-for="c in detail?.comments"
          :key="c.id"
          class="flex flex-col gap-0.5 border-b border-line pb-1.5"
        >
          <span class="flex items-center gap-2 text-[11.5px] text-muted">
            {{ c.authorName }} · {{ timeAgo(c.createdAt) }}
            <template v-if="actions.canRemoveComment(c.authorId)">
              <button
                type="button"
                class="hover:text-strong"
                :disabled="removingComment"
                :aria-label="confirmingComment === c.id ? tt('Confirm delete') : tt('Remove this comment')"
                @click="actions.deleteComment(c.id)"
              >{{ confirmingComment === c.id ? tt('Confirm delete') : '×' }}</button>
              <button
                v-if="confirmingComment === c.id"
                type="button"
                @click="confirmingComment = undefined"
              >{{ tt('Cancel') }}</button>
            </template>
          </span>
          <p class="m-0 whitespace-pre-wrap text-[12.5px] text-toned select-text">
            {{ c.text }}
          </p>
        </div>
        <form
          v-if="canEdit"
          class="flex flex-col gap-1.5"
          @submit.prevent="comment.submit"
        >
          <UiTextarea
            v-model="comment.text"
            :placeholder="tt('Add a comment')"
            :aria-label="tt('Add a comment')"
            rows="2"
            variant="plain"
          />
          <UiButton
            size="sm"
            type="submit"
            class="self-start"
            :disabled="comment.pending || !comment.text.trim()"
          >
            {{ tt('Comment') }}
          </UiButton>
        </form>
      </div>

      <details class="text-[12px] text-muted">
        <summary class="cursor-pointer">
          {{ tt('History') }}
        </summary>
        <p
          v-for="a in detail?.activity"
          :key="a.id"
          class="m-0 py-0.5"
        >
          {{ a.actorName || tt('Sync') }}: {{ a.summary }} · {{ timeAgo(a.createdAt) }}
        </p>
      </details>

      <UiButton
        v-if="canEdit"
        size="sm"
        tone="danger"
        class="self-start"
        :disabled="deleting"
        @click="actions.remove"
      >
        {{ state.confirming ? tt('Delete for good') : tt('Delete') }}
      </UiButton>
    </template>
  </aside>
</template>
