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
  let loginRevision = 0
  watch(draft, () => {
    revision++
    saved.value = false
    test.value = undefined
    lookup.value = undefined
  }, { deep: true, flush: 'sync' })
  watch(login, () => {
    loginRevision++
    lookup.value = undefined
  }, { flush: 'sync' })

  const { submit: save, pending: saving } = useSubmission(async () => {
    if (!loaded.value) return
    saved.value = false
    const submitted = revision
    const request = createRequest(draft.value)
    const result = await usersStore.setLdap(request)
    if (revision !== submitted) {
      if (request.bindPassword === draft.value.bindPassword) draft.value.bindPassword = ''
      draft.value.bindPasswordSet = result.bindPasswordSet
      return
    }
    draft.value = createDraft(result)
    saved.value = true
  })

  const { submit: check, pending: testing } = useAction(async (kind: 'connection' | 'user') => {
    const user = login.value.trim()
    if (!loaded.value || (kind === 'user' && !user)) return
    const settings = createRequest(draft.value)
    const checked = revision
    const checkedLogin = loginRevision
    const current = () => revision === checked && (kind !== 'user' || checkedLogin === loginRevision)
    try {
      if (kind === 'user') {
        const result = await usersStore.testLdapUser(settings, user)
        if (current()) lookup.value = result
      } else {
        const result = await usersStore.testLdap(settings)
        if (current()) test.value = result
      }
    } catch (cause) {
      if (!current()) return
      const message = errorText(cause)
      if (kind === 'user') lookup.value = { found: false, message }
      else test.value = { ok: false, message }
    }
  })

  return { draft, loaded, saved, test, login, lookup, writable, roles, error, save, saving, check, testing }
}
