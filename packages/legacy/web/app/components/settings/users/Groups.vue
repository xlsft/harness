<script setup lang="ts">
import { useDirectoryEditor } from '~/composables/users/useDirectoryEditor'
import { limitText, parseLimit, type GroupView, type QuotaLimits, type Quotas } from '~/lib/enterprise/types'
import type { UserView } from '~/lib/users/types'

const props = defineProps<{ users: UserView[] }>()
const emit = defineEmits<{ changed: [] }>()
const enterpriseStore = useEnterpriseStore()
const access = useAccess()
const adding = ref(false)

// Quota watches the limits object to distinguish an incoming value from a local edit.
const EMPTY_LIMITS: QuotaLimits = {}
const changingMembers = ref(new Set<string>())
const groups = ref<GroupView[]>([])
const quotas = ref<Quotas>({ users: {}, groups: {}, roles: {} })
const { open, pending, error, toggle, save, remove, update } = useDirectoryEditor({
  read: () => Promise.all([enterpriseStore.listGroups(), enterpriseStore.getQuotas()]),
  apply([directory, limits]) {
    if (sessionBudget.value === limitText(quotas.value.sessionUsd)) sessionBudget.value = limitText(limits.sessionUsd)
    groups.value = directory
    quotas.value = limits
  },
  destroy: id => enterpriseStore.deleteGroup({ id })
})
const newName = ref<string>('')
const sessionBudget = ref<string>('')

const canGroups = computed(() => access.can('directory.write'))
const canQuotas = computed(() => access.can('quotas.write'))

const SOURCE: Record<string, string> = { scim: 'SCIM', sso: 'identity provider', ldap: 'LDAP' }

const memberNames = (group: GroupView) => group.memberIds.map(id => props.users.find(user => user.id === id)?.name ?? id)

function create() {
  const name = newName.value
  if (!name.trim()) return
  return save(async () => {
    await enterpriseStore.createGroup(name)
    if (newName.value === name) {
      newName.value = ''
      adding.value = false
    }
  })
}

async function toggleMember({ id, memberIds }: GroupView, userId: string) {
  const next = memberIds.includes(userId) ? memberIds.filter(member => member !== userId) : [...memberIds, userId]
  if (changingMembers.value.has(id) || !canGroups.value) return
  changingMembers.value.add(id)
  try {
    if (await update(async () => {
      const saved = await enterpriseStore.setGroupMembers(id, next)
      const index = groups.value.findIndex(group => group.id === id)
      if (index >= 0) groups.value[index] = saved
    })) emit('changed')
  } finally {
    changingMembers.value.delete(id)
  }
}

function saveQuota(groupId: string, limits: QuotaLimits) {
  return update(() => enterpriseStore.setGroupQuota({ groupId, limits }))
}

function saveBudget() {
  const submitted = sessionBudget.value
  return update(async () => {
    const amount = parseLimit(submitted.trim())
    await enterpriseStore.setSessionBudget({ sessionUsd: amount })
    if (sessionBudget.value === submitted) sessionBudget.value = limitText(amount)
  })
}
</script>

<template>
  <UiSettingsSection
    class="mt-8"
    :title="tt('Groups and quotas')"
    :description="tt('Individual limits take priority, then the strictest group limit, then the role limit. Personal providers stay private and do not count toward these limits.')"
  >
    <UiNotice
      v-if="error && !adding"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <form
      v-if="access.can('quotas.read') || canQuotas"
      class="set-tile mb-6 flex flex-wrap items-center gap-3 p-4"
      @submit.prevent="saveBudget"
    >
      <div class="min-w-40 flex-1">
        <h3 class="text-[13px] font-medium text-strong">
          {{ tt('Session budget') }}
        </h3>
        <p class="set-desc">
          {{ tt('Maximum spend in USD for one session. Leave blank for no limit.') }}
        </p>
      </div>
      <UiInput
        v-model="sessionBudget"
        size="regular"
        inputmode="decimal"
        :placeholder="tt('Unlimited')"
        :aria-label="tt('Budget of one session in USD')"
        :disabled="!canQuotas"
        class="w-32 tabular-nums"
      />
      <UiButton
        v-if="canQuotas && sessionBudget !== limitText(quotas.sessionUsd)"
        size="md"
        type="submit"
      >
        {{ tt('Save') }}
      </UiButton>
    </form>

    <div class="flex items-center justify-between gap-3">
      <h3 class="m-0 text-[13px] font-semibold text-strong">
        {{ tt('Groups') }}
      </h3>
      <SettingsAddButton
        v-if="canGroups"
        :label="tt('Add group')"
        @click="adding = true"
      />
    </div>
    <p class="set-sub">
      {{ tt('Manage members and set a shared spending policy for each group.') }}
    </p>
    <SettingsAddDialog
      v-if="adding && canGroups"
      :title="tt('Add group')"
      :error="error"
      @close="adding = false"
    >
      <form
        :aria-label="tt('Add group')"
        class="flex flex-col gap-4"
        @submit.prevent="create"
      >
        <label class="flex flex-col gap-2 text-xs text-muted">{{ tt('Group name') }}
          <UiInput
            v-model="newName"
            size="regular"
            :placeholder="tt('For example, Engineering')"
            :aria-label="tt('New group name')"
            class="w-full"
          />
        </label>
        <UiButton
          size="md"
          variant="primary"
          type="submit"
          class="self-end"
          :disabled="pending || !newName.trim()"
        >
          {{ tt('Create group') }}
        </UiButton>
      </form>
    </SettingsAddDialog>

    <div
      v-if="groups.length"
      class="set-list [&>*]:set-tile [&>*]:overflow-hidden"
    >
      <UiDisclosureRow
        v-for="g in groups"
        :key="g.id"
        standalone
        :expanded="open === g.id"
        @toggle="toggle(g.id)"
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
          @save="saveQuota(g.id, $event)"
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
              :disabled="changingMembers.has(g.id)"
              @change="toggleMember(g, u.id)"
            >{{ u.name }} <span class="text-dimmed select-all">{{ u.email }}</span>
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
          <SettingsProviderRemove
            v-if="open === g.id"
            :target="g.name"
            :action="tt('Delete group')"
            :warning="tt('Confirm delete {0}', [g.name])"
            :disabled="pending || changingMembers.has(g.id)"
            :remove="() => remove(g.id)"
          />
        </div>
      </UiDisclosureRow>
    </div>
    <p
      v-else
      class="set-tile m-0 p-5 text-center text-[12.5px] text-muted"
    >
      {{ tt('No groups yet.') }}
    </p>
  </UiSettingsSection>
</template>
