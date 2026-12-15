<script setup lang="ts">
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import {
  TrackerAuthMethod,
  TrackerConnectionScope,
  VCS_OPTION_KEYS,
  type ConnectionInputInit,
  type KnowledgeCapabilities,
  type KnowledgeConnection,
  type KnowledgeInputInit,
  type SignInForm,
  type SignInSpec,
  type TrackerCapabilities,
  type TrackerConnection
} from '~/lib/issues/types'
import type { UiSelectOption } from '~~/modules/ui/types'

const props = defineProps<{
  variant: 'tracker' | 'knowledge'
  scope: TrackerConnectionScope
  provider: string
  capability?: TrackerCapabilities | KnowledgeCapabilities
  connection?: TrackerConnection | KnowledgeConnection
  trackers?: TrackerConnection[]
  refresh: () => Promise<void>
}>()
const emit = defineEmits<{ close: [] }>()
const store = useTrackersStore()
const vcsChoices = useVcsChoices()

const knowledge = computed<KnowledgeCapabilities | undefined>(() =>
  props.capability && 'borrowFrom' in props.capability ? props.capability : undefined
)
const lenders = computed<TrackerConnection[]>(() =>
  props.trackers?.filter(t => t.scope === props.scope && knowledge.value?.borrowFrom.includes(t.provider)) ?? []
)
const saved = props.connection
const source = saved && 'query' in saved ? saved : undefined
const firstMethod = props.capability?.authMethods[0] ?? TrackerAuthMethod.TOKEN
const form = ref<{
  name: string
  enabled: boolean
  allowPrivateNetwork: boolean
  signIn: SignInForm
  query: string
  borrow: string
}>({
  name: saved?.name ?? '',
  enabled: saved?.enabled ?? true,
  allowPrivateNetwork: saved?.allowPrivateNetwork ?? false,
  query: source?.query ?? '',
  borrow: saved ? source?.borrow?.id ?? '' : lenders.value[0]?.id ?? '',
  signIn: {
    id: saved?.id ?? '',
    baseUrl: saved?.baseUrl ?? '',
    auth: source ? source.auth || firstMethod : saved?.auth ?? firstMethod,
    login: saved?.login ?? '',
    oauthClientId: saved?.oauthClientId ?? '',
    options: { ...saved?.options },
    secret: '',
    oauthClientSecret: ''
  }
})

const note = ref<string>()

function createInput(): ConnectionInputInit | KnowledgeInputInit {
  const { name, signIn, borrow, allowPrivateNetwork, enabled, query } = form.value
  const input: ConnectionInputInit = {
    id: signIn.id,
    provider: props.provider,
    name: name.trim(),
    baseUrl: signIn.baseUrl.trim(),
    auth: borrow ? TrackerAuthMethod.UNSPECIFIED : signIn.auth,
    login: borrow ? '' : signIn.login.trim(),
    oauthClientId: borrow ? '' : signIn.oauthClientId.trim(),
    secret: borrow ? undefined : signIn.secret || undefined,
    oauthClientSecret: borrow ? undefined : signIn.oauthClientSecret || undefined,
    options: { ...signIn.options },
    allowPrivateNetwork,
    enabled
  }
  if (props.variant === 'tracker') return input
  return { ...input, query: query.trim(), borrowConnectionId: borrow }
}

const save = useFormSubmission(async () => {
  if (props.variant === 'tracker') await store.saveConnection(props.scope, createInput())
  else await store.saveKnowledgeConnection(props.scope, createInput())
  emit('close')
  await props.refresh()
})

const test = useFormSubmission(async () => {
  note.value = undefined
  const { id, secret } = form.value.signIn
  const target = id && !secret ? { id } : { draft: createInput() }
  const result = props.variant === 'tracker'
    ? await store.testConnection(props.scope, target)
    : await store.testKnowledgeConnection(props.scope, target)
  note.value = result.ok ? tt('Signed in as {0}', [result.displayName || result.login]) : result.error
})

const label = computed<string>(() => {
  if (saved) return tt('Change {0}', [form.value.name])
  return props.variant === 'tracker' ? tt('Connect a tracker') : tt('Connect a knowledge source')
})
const spec = computed<SignInSpec>(() => ({
  authMethods: form.value.borrow ? [] : props.capability?.authMethods ?? [],
  authHints: props.capability?.authHints ?? [],
  optionFields: props.capability?.optionFields ?? [],
  baseUrlPlaceholder: props.capability?.baseUrlPlaceholder ?? '',
  defaultBaseUrl: props.capability?.defaultBaseUrl ?? ''
}))
const signInOptions = computed<UiSelectOption[]>(() => [
  ...lenders.value.map(t => ({ value: t.id, label: tt('Use the sign-in of {0}', [t.name]) })),
  ...(props.capability?.authMethods.length ? [{ value: '', label: tt('Its own sign-in') }] : [])
])
</script>

<template>
  <form
    :aria-label="label"
    class="flex flex-col gap-2 border-t border-default p-3 sm:pl-13"
    @submit.prevent="save.submit"
  >
    <UiInput
      v-model="form.name"
      :placeholder="tt('Name')"
      :aria-label="tt('Name')"
      class="w-55"
    />
    <div
      v-if="signInOptions.length > 1 || form.borrow"
      class="flex flex-wrap items-center gap-2 text-xs text-toned"
    >
      <span>{{ tt('Sign-in') }}</span>
      <div class="w-75 max-w-full">
        <UiSelect
          v-model="form.borrow"
          :options="signInOptions"
          :aria-label="tt('Sign-in')"
        />
      </div>
    </div>
    <p
      v-if="form.borrow"
      class="m-0 text-xs text-muted"
    >
      {{ tt('Signs in as that tracker connection, every time: a new token there is used here at once, and nothing is copied.') }}
    </p>
    <SettingsConnectionsSignIn
      v-model="form.signIn"
      :spec="spec"
      :address-placeholder="form.borrow ? tt('Its own address, if not the tracker\'s (optional)') : undefined"
      :choices-for="scope === TrackerConnectionScope.ADMIN ? vcsChoices : {}"
      :hide-options="scope === TrackerConnectionScope.DEVICE ? VCS_OPTION_KEYS : []"
    />
    <p
      v-if="form.borrow && form.signIn.baseUrl.trim()"
      class="m-0 text-xs text-muted"
    >
      {{ tt('The tracker\'s sign-in is sent to this address: use it only for a host of the same service.') }}
    </p>
    <UiInput
      v-if="knowledge?.queryLanguage"
      v-model="form.query"
      :placeholder="tt('Narrow them, in {0}: {1}', [knowledge.queryLanguage, knowledge.queryExample])"
      :aria-label="tt('Which documents')"
      class="w-80"
    />
    <label
      v-if="scope === TrackerConnectionScope.ADMIN && !form.borrow"
      class="flex items-center gap-1.5 text-xs text-toned"
    >
      <UiToggle
        v-model="form.allowPrivateNetwork"
        :label="tt('Allow a private network address')"
      />
      {{ tt('Allow a private network address') }}
    </label>
    <UiNotice
      v-if="save.error.value"
      variant="error"
    >
      {{ save.error.value }}
    </UiNotice>
    <div class="flex flex-wrap items-center gap-2">
      <UiButton
        size="sm"
        variant="primary"
        type="submit"
        :disabled="save.pending.value"
      >
        {{ tt('Save') }}
      </UiButton>
      <UiButton
        size="sm"
        :disabled="save.pending.value || test.pending.value || (!form.borrow && form.signIn.auth === TrackerAuthMethod.OAUTH)"
        @click="test.submit"
      >
        {{ tt('Test') }}
      </UiButton>
      <UiButton
        size="sm"
        variant="ghost"
        @click="emit('close')"
      >
        {{ tt('Cancel') }}
      </UiButton>
      <span
        role="status"
        class="text-xs text-muted"
      >{{ test.pending.value ? tt('Testing…') : test.error.value || note }}</span>
    </div>
  </form>
</template>
