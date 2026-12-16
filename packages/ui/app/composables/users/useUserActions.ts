import { computed, onMounted, reactive, ref } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import type { useUserDirectory } from './useUserDirectory'
import type { NewUser, UserRole, UserView } from '~/lib/users/types'
import { useEnterpriseStore } from '~/stores/enterprise.store'
import { useUsersStore } from '~/stores/users.store'
import { downloadCsv } from '~~/modules/platform/download'

/**
 * Coordinate the active server’s role picker, account permissions and directory updates.
 * @param directory Current search and its local account updater.
 * @returns Creation and selection drafts, account actions, pending state and one-time credentials.
 */
export function useUserActions(directory: Pick<ReturnType<typeof useUserDirectory>, 'load' | 'refresh' | 'replace'>) {
  const access = useAccess()
  const roles = useRoles()
  const users = useUsersStore()
  const enterprise = useEnterpriseStore()
  const { error, run } = useSettingsAction()
  const { pending: saving, run: submit } = useSubmissionLock()
  const { confirming, confirmAction } = useActionConfirmation()
  const form = ref<NewUser>()
  const revealed = ref<{ email: string, password: string }>()
  const selection = ref({ id: '', password: '' })
  const pending = reactive(new Set<string>())
  const busy = computed<boolean>(() => pending.has(selection.value.id))

  const writable = computed<boolean>(() => access.can('users.write'))
  const permissions = computed(() => ({
    sessions: writable.value || access.can('sign_in.read'),
    quotas: access.can('quotas.read'),
    editQuotas: access.can('quotas.write'),
    groups: access.can('quotas.read') || access.can('directory.read'),
    usage: access.can('usage.read')
  }))

  // SettingsPage mounts this directory only after resolving users.read for the connection.
  onMounted(() => {
    void roles.load()
    void directory.load()
  })

  function toggle(user: UserView) {
    confirming.value = ''
    selection.value = { id: selection.value.id === user.id ? '' : user.id, password: '' }
  }

  async function change(user: UserView, action: () => Promise<void>, confirmation?: 'delete' | 'disable' | 'mfa') {
    if (!writable.value || selection.value.id !== user.id || pending.has(user.id)) return
    if (confirmation && !confirmAction(`${confirmation}:${user.id}`)) return
    pending.add(user.id)
    try {
      await run(action)
    } finally {
      pending.delete(user.id)
    }
  }

  const actions = {
    toggle,
    add() {
      form.value = { name: '', username: '', email: '', password: '', generatePassword: true, role: 'user', ldap: false }
    },
    create() {
      const draft = form.value
      if (!draft || !writable.value) return
      return submit(() => run(async () => {
        const { user, generatedPassword } = await users.create({ ...draft })
        if (generatedPassword) revealed.value = { email: user.email, password: generatedPassword }
        if (form.value === draft) form.value = undefined
        await directory.refresh()
      }))
    },
    setRole(user: UserView, role: UserRole) {
      if (role === user.role) return
      return change(user, async () => directory.replace(await users.setRole(user.id, role)))
    },
    setDisabled(user: UserView) {
      return change(user, async () => directory.replace(await users.setDisabled(user.id, !user.disabled)), user.disabled ? undefined : 'disable')
    },
    resetPassword(user: UserView, generate: boolean) {
      // A pending reset belongs to this draft even if the same account is reopened.
      const draft = selection.value
      return change(user, async () => {
        const password = await users.resetPassword(user.id, generate ? { generate: true } : { password: draft.password })
        draft.password = ''
        revealed.value = generate ? { email: user.email, password } : undefined
      })
    },
    remove(user: UserView) {
      return change(user, async () => {
        await users.remove(user.id)
        if (selection.value.id === user.id) toggle(user)
        await directory.refresh()
      }, 'delete')
    },
    resetMfa(user: UserView) {
      return change(user, async () => {
        await enterprise.resetUserMfa(user.id)
        await directory.refresh()
      }, 'mfa')
    },
    exportUsage(user: UserView) {
      if (!permissions.value.usage) return
      return run(async () => {
        const { csv } = await enterprise.exportUsage({ userId: user.id })
        downloadCsv(`harness-usage-${user.username || user.id}.csv`, csv)
      })
    }
  }

  return {
    actions, error, form, saving, revealed, selection, confirming, busy,
    writable, permissions, roleOptions: roles.options, roleHint: roles.hint
  }
}
