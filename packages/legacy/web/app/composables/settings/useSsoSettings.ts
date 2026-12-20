import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { computed, ref } from 'vue'
import { lines, type MfaPolicy, type SsoProviderView, type SsoSettings } from '~/lib/enterprise/types'
import type { UserRole } from '~/lib/users/types'
import { useIdentitySettings } from './useIdentitySettings'
import { useSsoProviderForm } from './useSsoProviderForm'

function createDraft(value: SsoSettings) {
  return { requireSso: value.requireSso, breakGlass: value.breakGlassLogins.join('\n') }
}

/**
 * Coordinate provider changes with the sign-in requirement and immediate MFA updates.
 * @returns The provider editor, policy drafts, section notices and independent actions.
 */
export function useSsoSettings() {
  const enterprise = useEnterpriseStore()
  const providers = ref<SsoProviderView[]>([])
  const settings = ref<ReturnType<typeof createDraft>>({ requireSso: false, breakGlass: '' })
  const mfa = useSubmissionLock()
  const mfaPolicy = ref<MfaPolicy>({ required: false, roles: [], exemptSso: false })
  let accepted = { ...settings.value }
  const { roles, writable, loading, error, run, useSubmission } = useIdentitySettings(() => load('initial'))
  const editor = useSsoProviderForm(useSubmission, () => load('providers'))
  const roleIds = computed<UserRole[]>(() => roles.roles.value.map(role => role.id))

  function matches(snapshot: typeof accepted) {
    return settings.value.requireSso === snapshot.requireSso && settings.value.breakGlass === snapshot.breakGlass
  }

  function accept(value: SsoSettings, before: typeof accepted) {
    accepted = createDraft(value)
    if (matches(before)) settings.value = { ...accepted }
  }

  async function load(scope: 'initial' | 'providers' | 'requirements') {
    // Enabled providers constrain mandatory SSO. A concurrent save owns its own verification.
    const before = accepted
    const verify = scope === 'requirements'
    const [list, requirements, mfa] = await Promise.all([
      verify ? undefined : enterprise.listSso(),
      matches(before) && (verify || !savingSettings.value) ? enterprise.getSsoSettings() : undefined,
      scope === 'initial' ? enterprise.getMfaPolicy() : undefined
    ])
    if (list) providers.value = list
    if (mfa) mfaPolicy.value = mfa
    if (requirements && before === accepted && (verify || !savingSettings.value)) accept(requirements, before)
  }

  const { submit: saveSettings, pending: savingSettings } = useSubmission(async () => {
    const draft = { ...settings.value }
    const saved = await enterprise.setSsoSettings({ requireSso: draft.requireSso, breakGlassLogins: lines(draft.breakGlass) })
    accept(saved, draft)
    await load('requirements')
  })

  function saveMfa(patch: Partial<MfaPolicy>) {
    if (!writable.value) return
    return mfa.run(async () => {
      const before = mfaPolicy.value
      mfaPolicy.value = { ...before, ...patch }
      const ok = await run(async () => {
        mfaPolicy.value = await enterprise.setMfaPolicy(mfaPolicy.value)
      })
      if (!ok) mfaPolicy.value = before
    })
  }

  function toggleMfaRole(role: UserRole) {
    const selected = mfaPolicy.value.roles
    return saveMfa({ roles: selected.includes(role) ? selected.filter(id => id !== role) : [...selected, role] })
  }

  return {
    providers, ...editor, roles, roleIds, writable, loading, error,
    settings, saveSettings, savingSettings, savingMfa: mfa.pending, mfaPolicy, saveMfa, toggleMfaRole
  }
}
