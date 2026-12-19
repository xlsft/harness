import { create } from '@bufbuild/protobuf'
import { ResetPasswordRequestSchema, type ResetPasswordRequest } from '~/gen/harness/auth/v1/admin_pb'
import { computed, onMounted, ref, watch } from 'vue'
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useDirectorySelection } from './useDirectorySelection'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'
import type { useUserDirectory } from './useUserDirectory'
import type { NewUser, UserRole, UserView } from '~/lib/users/types'
import { useEnterpriseStore } from '~/stores/enterprise.store'
import { useUsersStore } from '~/stores/users.store'
import { downloadCsv } from '~~/modules/platform/download'

/** Minimum length for local passwords in account creation and reset forms. */
export const USER_PASSWORD_MIN_LENGTH = 8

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
  const selection = useDirectorySelection()
  const { open, confirming, confirmAction } = selection
  const form = ref<NewUser>()
  const revealed = ref<{ email: string, password: string }>()
  const reset = ref<ResetPasswordRequest>(create(ResetPasswordRequestSchema))
  const pending = ref<Set<string>>(new Set())
  const busy = computed<boolean>(() => pending.value.has(open.value))

  const writable = computed<boolean>(() => access.can('users.write'))
  let permissionVersion = 0
  watch(writable, (allowed) => {
    if (allowed) return
    permissionVersion++
    form.value = undefined
    revealed.value = undefined
    confirming.value = ''
    reset.value = create(ResetPasswordRequestSchema, { userId: open.value })
  }, { flush: 'sync' })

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
    selection.toggle(user.id)
    reset.value = create(ResetPasswordRequestSchema, { userId: user.id })
  }

  async function change(user: UserView, action: () => Promise<void>, confirmation?: string) {
    if (!writable.value || open.value !== user.id || pending.value.has(user.id)) return
    if (confirmation && !confirmAction(confirmation)) return
    pending.value.add(user.id)
    try {
      await run(action)
    } finally {
      pending.value.delete(user.id)
    }
  }

  const actions = {
    toggle,
    add() {
      if (!writable.value) return
      form.value = { name: '', username: '', email: '', password: '', generatePassword: true, role: 'user', ldap: false }
    },
    create() {
      const version = permissionVersion
      const draft = form.value
      if (!draft || !writable.value || (draft.generatePassword && !draft.ldap && revealed.value)) return
      return submit(() => run(async () => {
        const { user, generatedPassword } = await users.create({ ...draft })
        if (version === permissionVersion && generatedPassword) revealed.value = { email: user.email, password: generatedPassword }
        if (form.value === draft) form.value = undefined
        await directory.refresh()
      }))
    },
    setRole(user: UserView, role: UserRole) {
      if (role === user.role) return
      return change(user, async () => directory.replace(await users.setRole(user.id, role)))
    },
    resetPassword(user: UserView, generate: boolean) {
      // A pending reset belongs to this draft even if the same account is reopened.
      const version = permissionVersion
      const submitted = reset.value
      if (generate && revealed.value) return
      const update = () => change(user, async () => {
        const { generatedPassword } = await users.resetPassword(generate ? { userId: submitted.userId, generate } : submitted)
        submitted.password = ''
        if (version !== permissionVersion) return
        if (generate) revealed.value = { email: user.email, password: generatedPassword }
        else if (revealed.value?.email === user.email) revealed.value = undefined
      })
      return generate ? submit(update) : update()
    },
    resolveActions(user: UserView) {
      function createAction(id: 'enable' | 'disable' | 'delete' | 'mfa', label: string, action: () => Promise<void>, confirmation?: string) {
        const key = `${id}:${user.id}`
        return {
          id,
          danger: id === 'delete' || id === 'disable',
          label: confirmation !== undefined && confirming.value === key ? confirmation : label,
          run: () => change(user, action, confirmation === undefined ? undefined : key)
        }
      }

      const buttons = []
      if (!user.isSelf) {
        const changeStatus = async () => directory.replace(await users.setDisabled(user.id, !user.disabled))
        buttons.push(user.disabled
          ? createAction('enable', tt('Enable'), changeStatus)
          : createAction('disable', tt('Disable'), changeStatus, tt('Confirm disable')))
        buttons.push(createAction('delete', tt('Delete'), async () => {
          await users.deleteUser({ userId: user.id })
          if (open.value === user.id) toggle(user)
          await directory.refresh()
        }, tt('Confirm delete {0}', [user.email])))
      }
      if (user.mfaEnabled) {
        buttons.push(createAction('mfa', tt('Reset 2FA'), async () => {
          await enterprise.resetUserMfa({ userId: user.id })
          await directory.refresh()
        }, tt('Confirm: remove their authenticator')))
      }
      return buttons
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
    actions, error, form, saving, revealed, open, reset, confirming, busy,
    writable, permissions, roleOptions: roles.options, roleHint: roles.hint
  }
}
