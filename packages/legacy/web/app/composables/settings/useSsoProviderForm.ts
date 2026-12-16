import { ref, shallowRef, watch } from 'vue'
import { lines, type SsoProviderView, type SsoTestResult } from '~/lib/enterprise/types'
import { useActionConfirmation } from './useActionConfirmation'
import { copyRoleMappings, type useIdentitySettings } from './useIdentitySettings'

function createDraft(provider: SsoProviderView) {
  return {
    ...provider,
    clientSecret: '',
    clearClientSecret: false,
    scopes: provider.scopes.join(' '),
    allowedDomains: provider.allowedDomains.join('\n'),
    allowedGroups: provider.allowedGroups.join('\n'),
    roleMappings: copyRoleMappings(provider.roleMappings)
  }
}

/** Editable provider fields with text inputs for list values and a write-only secret. */
export type SsoProviderDraft = ReturnType<typeof createDraft>

function createRequest(draft: SsoProviderDraft): SsoProviderView {
  return {
    ...draft,
    scopes: draft.scopes.split(/\s+/).filter(Boolean),
    allowedDomains: lines(draft.allowedDomains),
    allowedGroups: lines(draft.allowedGroups),
    roleMappings: copyRoleMappings(draft.roleMappings)
  }
}

/**
 * Own the selected OIDC or SAML provider independently of sign-in requirements and MFA.
 * @param useSubmission Bind each command to the sign-in section's write access, lock and error notice.
 * @param refresh Refresh the provider list and any dependent requirements after a change.
 * @returns The optional provider draft, current checks, confirmation and editor actions.
 */
export function useSsoProviderForm(useSubmission: ReturnType<typeof useIdentitySettings>['useSubmission'], refresh: () => Promise<void>) {
  const enterprise = useEnterpriseStore()
  const form = ref<SsoProviderDraft>()
  const result = shallowRef<SsoTestResult>()
  const { confirming, confirmAction } = useActionConfirmation()

  let revision = 0
  watch(form, (draft, previous) => {
    revision++
    result.value = undefined
    if (draft !== previous) confirming.value = ''
  }, { deep: true, flush: 'sync' })

  function edit(provider?: SsoProviderView) {
    form.value = provider && createDraft(provider)
  }

  const { submit: test, pending: testing } = useSubmission(async () => {
    if (!form.value) return
    const current = revision
    result.value = undefined
    try {
      const checked = await enterprise.testSso(createRequest(form.value))
      if (current === revision) result.value = checked
    } catch (cause) {
      if (current === revision) throw cause
    }
  })

  const { submit: change, pending: changing } = useSubmission(async (action: 'save' | 'delete') => {
    const draft = form.value
    if (!draft) return
    if (action === 'delete' && (!draft.id || !confirmAction(draft.id))) return
    const before = { ...draft }
    let saved: SsoProviderView | undefined
    try {
      if (action === 'save') saved = await enterprise.saveSso(createRequest(draft))
      else await enterprise.deleteSsoProvider({ id: draft.id })
    } catch (cause) {
      if (form.value === draft) throw cause
      return
    }
    if (form.value === draft) {
      // Mapping rows are replaced on edit. Keep new input while adopting the assigned ID and URLs.
      const changes = Object.entries(draft).filter(([key, value]) => value !== before[key as keyof SsoProviderDraft])
      form.value = saved && { ...createDraft(saved), ...Object.fromEntries(changes) }
    }
    await refresh()
  })

  return { form, result, confirming, edit, change, changing, test, testing }
}
