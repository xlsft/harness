<script setup lang="ts">
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { useActionConfirmation } from '~/composables/settings/useActionConfirmation'
import { useSettingsAction } from '~/composables/settings/useSettingsAction'

// Settings > Users, under the list: groups and the quotas per group and per role, and the budget of one session. Local groups
// are edited here; those from SCIM, an identity provider or LDAP follow their source, but can carry a quota all the same.
import { limitText, parseLimit, type GroupView, type QuotaLimits, type Quotas } from '~/lib/enterprise/types'
import type { UserView } from '~/lib/users/types'

const props = defineProps<{ users: UserView[] }>()
const emit = defineEmits<{ changed: [] }>()
const enterpriseStore = useEnterpriseStore()
const access = useAccess()
const roles = useRoles()

// Quota watches the limits object to distinguish an incoming value from a local edit.
const EMPTY_LIMITS: QuotaLimits = {}
const groups = ref<GroupView[]>([])
const quotas = ref<Quotas>({ users: {}, groups: {}, roles: {} })
const { error, run } = useSettingsAction()
const { pending: creating, run: submit } = useSubmissionLock()
const newName = ref<string>('')
const open = ref<string>('')
const { confirming, confirmAction } = useActionConfirmation()
const sessionBudget = ref<string>('')

const canGroups = computed(() => access.can('directory.write'))
const canQuotas = computed(() => access.can('quotas.write'))

const roleRows = computed(() => roles.roles.value.map(({ id }) => ({ id, label: roles.label(id) })))
const SOURCE: Record<string, string> = { scim: 'SCIM', sso: 'identity provider', ldap: 'LDAP' }

const memberNames = (group: GroupView) => group.memberIds.map(id => props.users.find(user => user.id === id)?.name ?? id)

async function load() {
  const [directory, limits] = await Promise.all([enterpriseStore.listGroups(), enterpriseStore.getQuotas()])
  groups.value = directory
  quotas.value = limits
  sessionBudget.value = limitText(limits.sessionUsd)
}

async function update(action: () => Promise<unknown>) {
  const saved = await run(action)
  if (saved) await run(load)
  // A membership change still needs to reach the user list if this refresh fails.
  return saved
}

async function create() {
  const name = newName.value
  if (!name.trim()) return
  await update(async () => {
    await enterpriseStore.createGroup(name)
    if (newName.value === name) newName.value = ''
  })
}

function remove(id: string) {
  if (confirmAction(id)) return update(() => enterpriseStore.deleteGroup(id))
}

async function toggleMember({ id, memberIds }: GroupView, userId: string) {
  const next = memberIds.includes(userId) ? memberIds.filter(member => member !== userId) : [...memberIds, userId]
  if (await update(() => enterpriseStore.setGroupMembers(id, next))) emit('changed')
}

function saveQuota(scope: 'group' | 'role', id: string, limits: QuotaLimits) {
  return update(() => scope === 'group' ? enterpriseStore.setGroupQuota(id, limits) : enterpriseStore.setRoleQuota(id, limits))
}

function saveBudget() {
  return update(() => enterpriseStore.setSessionBudget(parseLimit(sessionBudget.value.trim())))
}

onMounted(() => run(load))
onMounted(() => roles.load())
</script>

<template>
  <UiSettingsSection
    class="mt-8"
    :title="tt('Groups and quotas')"
    :description="tt('Spend limits the organization sets, in USD per UTC day and calendar month. For a user, their own limit applies, else the strictest of their groups\', else their role\'s. Spend on someone\'s personal providers counts towards none of these, and their own provider limits stay visible only to them.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <h3 class="m-0 mb-2 text-[12.5px] font-semibold text-strong">
      {{ tt('Per role') }}
    </h3>
    <div class="mb-4 flex flex-col gap-2 border border-default px-3 py-3">
      <div
        v-for="role in roleRows"
        :key="role.id"
        class="flex flex-wrap items-center gap-3"
      >
        <span class="w-[70px] text-[12px] text-toned">{{ role.label }}</span>
        <SettingsUsersQuota
          :limits="quotas.roles[role.id] ?? EMPTY_LIMITS"
          :name="role.label"
          :readonly="!canQuotas"
          @save="saveQuota('role', role.id, $event)"
        />
      </div>
      <form
        class="flex flex-wrap items-center gap-3 border-t border-default pt-2 text-[11.5px] text-muted"
        @submit.prevent="saveBudget"
      >
        <span class="w-[70px] text-[12px] text-toned">{{ tt('Session') }}</span>
        <label class="flex items-center gap-1.5">{{ tt('One session $') }}
          <UiInput
            v-model="sessionBudget"
            inputmode="decimal"
            placeholder="no limit"
            :aria-label="tt('Budget of one session in USD')"
            :disabled="!canQuotas"
            class="w-[92px] bg-default"
          />
        </label>
        <UiButton
          v-if="canQuotas"
          size="sm"
          type="submit"
        >
          {{ tt('Save') }}
        </UiButton>
      </form>
    </div>

    <h3 class="m-0 mb-2 text-[12.5px] font-semibold text-strong">
      {{ tt('Groups') }}
    </h3>
    <form
      v-if="canGroups"
      :aria-label="tt('Add group')"
      class="mb-2 flex items-center gap-2"
      @submit.prevent="submit(create)"
    >
      <UiInput
        v-model="newName"
        size="regular"
        :placeholder="tt('New group')"
        :aria-label="tt('New group name')"
        class="max-w-[260px] flex-1 bg-default"
      />
      <UiButton
        size="sm"
        type="submit"
        :disabled="creating || !newName.trim()"
      >
        {{ tt('Add group') }}
      </UiButton>
    </form>

    <div
      v-if="groups.length"
      class="overflow-hidden border border-default"
    >
      <UiDisclosureRow
        v-for="g in groups"
        :key="g.id"
        :expanded="open === g.id"
        @toggle="open = open === g.id ? '' : g.id"
      >
        <template #summary>
          <span class="min-w-0 flex-1 truncate text-strong">{{ g.name }}</span>
          <span
            v-if="SOURCE[g.source]"
            class="border border-default px-1 text-[10.5px] text-muted"
          >{{ SOURCE[g.source] }}</span>
          <span class="text-[11.5px] text-dimmed">{{ g.memberIds.length }} {{ g.memberIds.length === 1 ? 'member' : 'members' }}</span>
        </template>
        <SettingsUsersQuota
          :limits="quotas.groups[g.id] ?? EMPTY_LIMITS"
          :name="g.name"
          :readonly="!canQuotas"
          @save="saveQuota('group', g.id, $event)"
        />
        <div
          v-if="g.source === 'local' && canGroups"
          class="flex flex-col gap-1"
        >
          <span class="text-[11.5px] text-muted">{{ tt('Members') }}</span>
          <label
            v-for="u in users"
            :key="u.id"
            class="flex items-center gap-2 text-[12px] text-toned"
          >
            <input
              type="checkbox"
              :checked="g.memberIds.includes(u.id)"
              @change="toggleMember(g, u.id)"
            >{{ u.name }} <span class="text-dimmed">{{ u.email }}</span>
          </label>
        </div>
        <p
          v-else
          class="m-0 text-[11.5px] text-muted"
        >
          {{ memberNames(g).join(', ') || tt('No members.') }}<template v-if="g.source !== 'local'">
            {{ tt('Membership comes from {0}.', [SOURCE[g.source] ?? g.source]) }}
          </template>
        </p>
        <div v-if="g.source === 'local' && canGroups">
          <UiButton
            size="xs"
            tone="danger"
            @click="remove(g.id)"
          >
            {{ confirming === g.id ? tt('Confirm delete {0}', [g.name]) : tt('Delete group') }}
          </UiButton>
        </div>
      </UiDisclosureRow>
    </div>
    <p
      v-else
      class="m-0 border border-default px-3 py-4 text-center text-[12.5px] text-muted"
    >
      {{ tt('No groups yet.') }}
    </p>
  </UiSettingsSection>
</template>
