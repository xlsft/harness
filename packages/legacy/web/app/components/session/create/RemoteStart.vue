<script setup lang="ts">
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useRemoteFolders } from '~/composables/hosts/useRemoteFolders'
import { errorText } from '~/lib/error'
// Start on a machine (phone dispatch, docs/design/chat.md): a new session on one of the user's other machines that is
// online and takes remote starts, in one of its recent folders, in a chosen mode. The server and that machine decide
// whether it may start; this only collects the choice and opens the session once it exists.
import { REMOTE_MODES, type MachineView, type RemoteStartInput } from '~/lib/remote/types'
import type { UiSelectOption } from '~~/modules/ui/types'

const emit = defineEmits<{ close: [], started: [id: string] }>()
const remoteStore = useRemoteStore()
const preferences = usePreferencesStore()
const store = useSessionStore()

const machines = ref<MachineView[]>([])
const draft = ref<RemoteStartInput>({ hostId: '', folder: '', mode: 'default', message: '' })
const listing = useRemoteFolders(() => draft.value.hostId)
const { pending: busy, run: submit } = useSubmissionLock()
const loading = ref<boolean>(true)
const error = ref<string>()
const policyOff = ref<boolean>(false)

const MODE_LABELS: Record<string, string> = {
  default: tt('Ask before edits and commands'),
  acceptEdits: tt('Accept edits'),
  plan: tt('Plan first'),
  auto: tt('Auto'),
  dontAsk: tt('Don\'t ask (deny what would ask)')
}

// A machine signed in again gets a new device, so one computer can be listed many times: keep one per name, the one that
// can take the start, else the one online, else the one seen last.
const rank = (m: MachineView) => (m.online && m.remoteStarts ? 2 : m.online ? 1 : 0)
const distinct = computed<MachineView[]>(() => {
  const best = new Map<string, MachineView>()
  for (const m of machines.value) {
    const key = m.name || m.hostId
    const had = best.get(key)
    if (!had || rank(m) > rank(had) || (rank(m) === rank(had) && m.lastSeenAt > had.lastSeenAt)) best.set(key, m)
  }
  return [...best.values()]
})
const usable = computed<MachineView[]>(() => distinct.value.filter(m => m.online && m.remoteStarts))
const others = computed<MachineView[]>(() => distinct.value.filter(m => !(m.online && m.remoteStarts)).sort((a, b) => rank(b) - rank(a) || b.lastSeenAt.localeCompare(a.lastSeenAt)))
const OTHERS_SHOWN = 3
const fields = computed<{
  key: 'hostId' | 'folder' | 'mode'
  label: string
  options: UiSelectOption[]
  disabled?: boolean
  placeholder?: string
}[]>(() => [
  {
    key: 'hostId', label: tt('Machine'),
    options: usable.value.map(m => ({ value: m.hostId, label: m.name || tt('Unnamed machine') }))
  },
  {
    key: 'folder', label: tt('Folder'),
    options: listing.value.folders.map(f => ({ value: f.path, label: f.name || f.path, hint: f.branch ? `${f.path} · ${f.branch}` : f.path })),
    disabled: listing.value.loading || !listing.value.folders.length,
    placeholder: listing.value.loading ? tt('Asking the machine…') : tt('No recent folders')
  },
  {
    key: 'mode', label: tt('Mode'),
    options: REMOTE_MODES.filter(m => !(store.disabledModes as string[]).includes(m)).map(m => ({ value: m, label: MODE_LABELS[m] ?? m }))
  }
])
const canStart = computed<boolean>(() => !!draft.value.hostId && !!draft.value.folder && !!draft.value.message.trim() && !busy.value)

onMounted(async () => {
  try {
    policyOff.value = (await preferences.read().catch(() => undefined))?.managedPolicy?.remoteStartsDisabled ?? false
    machines.value = await remoteStore.machines()
    draft.value.hostId = usable.value[0]?.hostId ?? ''
  } catch (e) {
    error.value = errorText(e)
  } finally {
    loading.value = false
  }
})

watch(listing, (snapshot) => {
  draft.value.folder = snapshot.folders[0]?.path ?? ''
  error.value = snapshot.error
}, { flush: 'sync' })

function start() {
  if (!canStart.value) return
  return submit(async () => {
    error.value = undefined
    try {
      const id = await remoteStore.start({ ...draft.value })
      draft.value.message = ''
      emit('started', id)
    } catch (cause) {
      error.value = errorText(cause)
    }
  })
}
</script>

<template>
  <form
    :aria-label="tt('Start on a machine')"
    class="flex min-h-0 flex-col text-xs"
    @submit.prevent="start"
  >
    <div class="dialog-head">
      <UiIcon
        name="monitor"
        :size="14"
        class="text-muted"
      />
      <h2 class="dialog-title">
        {{ tt('Start on a machine') }}
      </h2>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        @click="emit('close')"
      />
    </div>
    <div class="dialog-body flex flex-col gap-4">
      <p class="set-desc">
        {{ tt('The session runs on that machine, in one of its recent folders, and shows up here when it starts.') }}
      </p>

      <div
        v-if="loading"
        class="flex justify-center py-5"
      >
        <UiLoader variant="inline" />
      </div>
      <p
        v-else-if="policyOff"
        role="status"
        class="set-tile p-4 text-xs text-toned"
      >
        {{ tt('Your organization\'s policy turned remote starts off.') }}
      </p>
      <p
        v-else-if="!loading && !usable.length"
        role="status"
        class="set-tile p-4 text-xs text-toned"
      >
        {{ tt('None of your machines is online and taking remote starts. On the machine, turn on Settings > Remote > Allow remote starts, and keep it online.') }}
      </p>

      <template v-if="usable.length && !policyOff">
        <label
          v-for="field in fields"
          :key="field.key"
          class="dialog-field"
        >
          <span>{{ field.label }}</span>
          <UiSelect
            v-model="draft[field.key]"
            :options="field.options"
            :disabled="field.disabled"
            :placeholder="field.placeholder"
            :aria-label="field.label"
          />
        </label>
        <label class="dialog-field">{{ tt('What should it do?') }}
          <UiTextarea
            v-model="draft.message"
            :aria-label="tt('What should it do?')"
            rows="3"
            variant="plain"
            size="regular"
          />
        </label>
      </template>

      <p
        v-if="error"
        role="alert"
        class="m-0 rounded-box border border-bad px-3 py-2 text-[12px] text-bad"
      >
        {{ error }}
      </p>

      <div
        v-if="others.length"
        class="flex flex-col gap-1 text-[11.5px]"
      >
        <span class="text-muted">{{ tt('Not available now') }}</span>
        <div
          v-for="m in others.slice(0, OTHERS_SHOWN)"
          :key="m.hostId"
          class="flex items-center gap-2"
        >
          <UiIcon
            name="monitor"
            :size="12"
            class="text-muted"
          />
          <span class="min-w-0 flex-1 truncate text-toned">{{ m.name || tt('Unnamed machine') }}</span>
          <span class="shrink-0 text-muted">{{ m.online ? tt('remote starts off') : tt('offline') }}</span>
        </div>
        <span
          v-if="others.length > OTHERS_SHOWN"
          class="text-muted"
        >{{ tt('and {0} more', [others.length - OTHERS_SHOWN]) }}</span>
      </div>
    </div>
    <div
      v-if="usable.length && !policyOff"
      class="dialog-actions"
    >
      <UiButton
        size="md"
        variant="primary"
        type="submit"
        :disabled="!canStart"
      >
        {{ busy ? tt('Starting…') : tt('Start') }}
      </UiButton>
    </div>
  </form>
</template>
