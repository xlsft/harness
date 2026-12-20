import { computed, ref, watch } from 'vue'
import { useConnectionActions } from '~/composables/connections/useConnectionActions'
import { tt } from '~~/modules/locales/runtime'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import {
  TrackerAuthMethod,
  takesSecret,
  type TrackerConnectionScope,
  type ConnectionInputInit,
  type KnowledgeCapabilities,
  type KnowledgeConnection,
  type KnowledgeInputInit,
  type SignInForm,
  type SignInSpec,
  type TrackerCapabilities,
  type TrackerConnection
} from '~/lib/issues/types'

/** Selected provider and scope with the connections eligible for borrowed sign-in. */
export interface ConnectionFormProps {
  variant: 'tracker' | 'knowledge'
  scope: TrackerConnectionScope
  provider: string
  capability?: TrackerCapabilities | KnowledgeCapabilities
  connection?: TrackerConnection | KnowledgeConnection
  trackers?: TrackerConnection[]
  refresh: () => Promise<void>
}

/**
 * Build one detached tracker or knowledge draft for the selected provider.
 * @param props Selected connection, capability and catalog refresh.
 * @param close Close the submitted editor on success.
 * @returns Sign-in choices, field specification and actions scoped to this draft.
 */
export function useConnectionForm(props: ConnectionFormProps, close: () => void) {
  const store = useTrackersStore()
  const tracker = props.variant === 'tracker'
  const write = tracker ? store.saveConnection : store.saveKnowledgeConnection
  const check = tracker ? store.testConnection : store.testKnowledgeConnection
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
    if (tracker) return input
    return { ...input, query: query.trim(), borrowConnectionId: borrow }
  }

  const addressChanged = computed(() => !!saved && form.value.signIn.baseUrl.trim() !== saved.baseUrl.trim())
  const credentialNotice = computed(() => {
    if (!addressChanged.value) return
    const { signIn, borrow } = form.value
    if (borrow || signIn.auth === TrackerAuthMethod.OAUTH || signIn.auth === TrackerAuthMethod.VCS_CONNECTION) {
      return tt('Create a separate connection to authorize the new address.')
    }
    if (takesSecret(signIn.auth) && !signIn.secret.trim()) return tt('Enter the secret again for the new address.')
  })

  watch(() => form.value.signIn.baseUrl.trim(), () => {
    if (!saved) return
    form.value.signIn.secret = ''
    form.value.signIn.oauthClientSecret = ''
  }, { flush: 'sync' })

  const save = useFormSubmission(async () => {
    if (credentialNotice.value) return
    const connection = store.connection
    await write(props.scope, createInput())
    if (connection !== store.connection) return
    close()
    await props.refresh()
  })

  const checks = useConnectionActions(() => store.connection, (_, message) => {
    note.value = message
  })
  const testing = computed<boolean>(() => checks.busy(props.provider, 'test'))
  const canTest = computed<boolean>(() => !credentialNotice.value && !save.pending.value && !testing.value && (!!form.value.borrow || form.value.signIn.auth !== TrackerAuthMethod.OAUTH))

  function test() {
    if (!canTest.value) return
    note.value = undefined
    return checks.run(props.provider, async (signal) => {
      const { id, secret } = form.value.signIn
      const target = id && !secret && !addressChanged.value && !form.value.borrow ? { id } : { draft: createInput() }
      const result = await check(props.scope, target)
      if (!signal.aborted) note.value = result.ok ? tt('Signed in as {0}', [result.displayName || result.login]) : result.error
    }, 'test')
  }

  const spec = computed<SignInSpec>(() => ({
    authMethods: form.value.borrow ? [] : props.capability?.authMethods ?? [],
    authHints: props.capability?.authHints ?? [],
    optionFields: props.capability?.optionFields ?? [],
    baseUrlPlaceholder: props.capability?.baseUrlPlaceholder ?? '',
    defaultBaseUrl: props.capability?.defaultBaseUrl ?? ''
  }))

  watch([form, () => store.connection], () => {
    checks.cancel()
    note.value = undefined
  }, { deep: true, flush: 'sync' })

  return { form, credentialNotice, addressChanged, knowledge, lenders, spec, save, note, testing, canTest, test }
}
