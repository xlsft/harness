import { ref, watch } from 'vue'
import { errorText } from '~/lib/error'
import { emptyLdapSettings, type LdapSettings, type LdapTestResult, type LdapUserLookup } from '~/lib/users/types'
import { copyRoleMappings, useIdentitySettings } from './useIdentitySettings'

function createDraft(settings: LdapSettings) {
  return {
    ...settings,
    urls: settings.urls.join('\n'),
    breakGlassLogins: settings.breakGlassLogins.join('\n'),
    roleMappings: copyRoleMappings(settings.roleMappings)
  }
}

/** Editable directory settings with multiline server URLs and recovery logins. */
export type LdapDraft = ReturnType<typeof createDraft>

function createRequest(form: LdapDraft): LdapSettings {
  const lines = (text: string) => text.split(/[\n,]/).map(line => line.trim()).filter(Boolean)
  return {
    ...form,
    urls: lines(form.urls),
    breakGlassLogins: lines(form.breakGlassLogins),
    roleMappings: copyRoleMappings(form.roleMappings)
  }
}

/**
 * Keep LDAP verification feedback independent of the directory save notice.
 * @returns A detached settings draft, lookup input and the actions available to the current administrator.
 */
export function useLdapForm() {
  const usersStore = useUsersStore()
  const draft = ref<LdapDraft>(createDraft(emptyLdapSettings()))
  const saved = ref<boolean>(false)
  const test = ref<LdapTestResult>()
  const login = ref<string>('')
  const lookup = ref<LdapUserLookup | { found: false, message: string }>()
  const { loaded, writable, roles, error, useAction, useSubmission } = useIdentitySettings(async () => {
    draft.value = createDraft(await usersStore.getLdap())
  })

  let revision = 0
  let lookupRevision = 0
  watch(draft, () => {
    revision++
    saved.value = false
    test.value = undefined
    lookup.value = undefined
  }, { deep: true, flush: 'sync' })
  watch(login, () => {
    lookupRevision++
    lookup.value = undefined
  }, { flush: 'sync' })

  const { submit: save, pending: saving } = useSubmission(async () => {
    if (!loaded.value) return
    saved.value = false
    const before = { ...draft.value }
    const accepted = createDraft(await usersStore.setLdap(createRequest(draft.value)))
    // The mapping editor replaces its array, so a shallow snapshot also detects rule edits.
    const changes = Object.entries(draft.value).filter(([key, value]) => before[key as keyof LdapDraft] !== value)
    draft.value = { ...accepted, ...Object.fromEntries(changes) }
    saved.value = !changes.length
  })

  const { submit: check, pending: testing } = useAction(async (kind: 'connection' | 'user') => {
    const user = login.value.trim()
    if (!loaded.value || (kind === 'user' && !user)) return
    const settings = createRequest(draft.value)
    const current = revision
    const query = lookupRevision
    try {
      if (kind === 'user') {
        const result = await usersStore.testLdapUser(settings, user)
        if (current === revision && query === lookupRevision) lookup.value = result
      } else {
        const result = await usersStore.testLdap(settings)
        if (current === revision) test.value = result
      }
    } catch (cause) {
      if (current !== revision || (kind === 'user' && query !== lookupRevision)) return
      const message = errorText(cause)
      if (kind === 'user') lookup.value = { found: false, message }
      else test.value = { ok: false, message }
    }
  })

  return { draft, loaded, saved, test, login, lookup, writable, roles, error, save, saving, check, testing }
}
