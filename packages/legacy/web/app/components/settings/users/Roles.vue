<script setup lang="ts">
// Roles (docs/design/roles.md): the built-ins and the organization's custom roles, each a set of permissions from the
// server's fixed catalog. Built-ins are shown read-only; a custom role can be changed by whoever holds roles.write and
// every permission it grants. The server enforces all of it; this only offers what it would accept.
import { useDirectoryEditor } from '~/composables/users/useDirectoryEditor'
import { limitText, type QuotaLimits, type Quotas, type PermissionView, type RoleInput, type RoleView } from '~/lib/enterprise/types'

const enterpriseStore = useEnterpriseStore()
const access = useAccess()
const shared = useRoles()

const limits = ref<Quotas['roles']>({})
const EMPTY_LIMITS: QuotaLimits = {}
const canReadLimits = computed(() => access.can('quotas.read'))
const canReadRoles = computed(() => access.can('roles.read'))
const roles = ref<RoleView[]>([])
const permissions = ref<PermissionView[]>([])
const { save, remove, select, toggle, update, loading, error, pending: busy, open } = useDirectoryEditor({
  prepare: access.load,
  async read() {
    if (!enterpriseStore.connected) return
    return Promise.all([
      shared.refresh(),
      canReadRoles.value ? enterpriseStore.listPermissions() : [],
      canReadLimits.value ? enterpriseStore.getQuotas() : undefined
    ])
  },
  apply(snapshot) {
    if (!snapshot) return
    const [rows, catalog, quotas] = snapshot
    limits.value = quotas?.roles ?? {}
    if (!rows) return
    roles.value = rows
    permissions.value = catalog
  },
  destroy: id => enterpriseStore.deleteRole({ id, moveMembersToUser: true })
})
const draft = ref<RoleInput>({ name: '', description: '', permissions: [] })
const canWrite = computed(() => access.can('roles.write'))

const areas = computed(() => {
  const groups = new Map<string, { area: string, label: string, permissions: PermissionView[] }>()
  for (const permission of permissions.value) {
    const { area, areaLabel } = permission
    const group = groups.get(area)
    if (group) group.permissions.push(permission)
    else groups.set(area, { area, label: areaLabel, permissions: [permission] })
  }
  return [...groups.values()]
})

function edit(role?: RoleView) {
  if (role) toggle(role.id)
  else select('new')
  draft.value = {
    name: role?.name ?? '',
    description: role?.description ?? '',
    permissions: [...(role?.permissions ?? [])]
  }
}

function togglePermission(id: string) {
  const ids = draft.value.permissions
  draft.value.permissions = ids.includes(id) ? ids.filter(key => key !== id) : [...ids, id]
}

function saveRole() {
  const id = open.value
  const current = draft.value
  const input = { ...current, permissions: [...current.permissions] }
  return save(async () => {
    const saved = id === 'new' ? await enterpriseStore.createRole(input) : await enterpriseStore.updateRole(id, input)
    if (open.value === id && draft.value === current) select(saved.id)
  })
}

const current = computed(() => roles.value.find(role => role.id === open.value))
function describeLimit(value?: number) {
  return value === undefined ? tt('Unlimited') : '$' + limitText(value)
}

function saveLimits(id: string, value: QuotaLimits) {
  return update(() => enterpriseStore.setRoleQuota(id, value))
}
const editable = computed(() => canWrite.value && (current.value?.editable ?? open.value === 'new'))
const grantable = (id: string) => access.can(id) || draft.value.permissions.includes(id)
</script>

<template>
  <UiSettingsSection
    :title="tt('Permissions')"
    :description="tt('Choose what each role can do and how much it can spend. Assign roles to people in Users.')"
  >
    <template #actions>
      <SettingsAddButton
        v-if="canWrite"
        :label="tt('Add role')"
        :disabled="busy || loading"
        @click="edit()"
      />
    </template>
    <UiNotice
      v-if="error && !open"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <SettingsLoader
      v-if="loading"
      inline
    />
    <div
      v-else
      class="set-list [&>*]:set-tile [&>*]:overflow-hidden"
    >
      <button
        v-for="role in roles"
        :key="role.id"
        type="button"
        class="flex items-center gap-3 p-4 text-left hover:bg-hover"
        :aria-expanded="open === role.id"
        @click="edit(role)"
      >
        <span class="min-w-0 flex-1">
          <span class="flex items-center gap-2 text-[13px] font-medium text-strong">
            <span class="truncate">{{ role.name }}</span>
            <span
              v-if="role.builtin"
              class="text-xs font-normal text-muted"
            >{{ tt('Built-in') }}</span>
          </span>
          <span class="set-desc">{{ tt('{0} permissions', [role.permissions.length]) }} · {{ role.memberCount }} {{ role.memberCount === 1 ? tt('member') : tt('members') }}</span>
        </span>
        <span
          v-if="canReadLimits && limits[role.id]?.dailyUsd == null && limits[role.id]?.monthlyUsd == null"
          class="text-xs text-muted"
        >{{ tt('Unlimited') }}</span>
        <span
          v-else-if="canReadLimits"
          class="text-right text-xs text-muted tabular-nums"
        >
          <span class="block">{{ tt('Daily {0}', [describeLimit(limits[role.id]?.dailyUsd)]) }}</span>
          <span>{{ tt('Monthly {0}', [describeLimit(limits[role.id]?.monthlyUsd)]) }}</span>
        </span>
        <UiIcon
          name="right"
          :size="14"
          class="text-muted"
        />
      </button>
    </div>
    <SettingsAddDialog
      v-if="current || (open === 'new' && canWrite)"
      :title="current?.name ?? tt('Add role')"
      :error="error"
      @close="select('')"
    >
      <template #default>
        <div class="flex flex-col gap-4 text-xs">
          <div
            v-if="current && canReadLimits"
            class="set-tile flex flex-col gap-3 p-4"
          >
            <h3 class="text-[13px] font-semibold text-strong">
              {{ tt('Spending limits') }}
            </h3>
            <p class="set-desc">
              {{ tt('USD per UTC day and calendar month. Leave a field blank for unlimited use.') }}
            </p>
            <SettingsUsersQuota
              :key="current.id"
              :limits="limits[current.id] ?? EMPTY_LIMITS"
              :name="current.name"
              :readonly="!access.can('quotas.write')"
              @save="saveLimits(current.id, $event)"
            />
          </div>
          <template v-if="editable">
            <UiField
              v-model="draft.name"
              :label="tt('Name')"
              :aria-label="tt('Role name')"
              class="w-full"
            />
            <UiField
              v-model="draft.description"
              :label="tt('Description')"
              :aria-label="tt('Role description')"
            />
          </template>
          <p
            v-else-if="current?.description"
            class="m-0 text-toned"
          >
            {{ current?.description }}
          </p>

          <div
            v-for="a in areas"
            :key="a.area"
            class="set-tile flex flex-col gap-3 p-4"
          >
            <span class="text-[13px] font-semibold text-strong">{{ a.label }}</span>
            <label
              v-for="p in a.permissions"
              :key="p.id"
              class="flex items-center justify-between gap-3 text-strong"
              :title="p.id"
            >
              <span class="flex flex-col gap-0.5">{{ p.label }}<span
                v-if="p.description"
                class="text-muted"
              >{{ p.description }}</span></span>
              <UiToggle
                :label="p.label"
                :model-value="editable ? draft.permissions.includes(p.id) : !!current?.permissions.includes(p.id)"
                :disabled="!editable || busy || !grantable(p.id)"
                @update:model-value="togglePermission(p.id)"
              />
            </label>
          </div>
        </div>
      </template>
      <template
        v-if="editable"
        #footer
      >
        <SettingsProviderRemove
          v-if="current"
          :key="current.id"
          :target="current.name"
          :action="tt('Delete role')"
          :warning="current.memberCount ? tt('Confirm: {0} members become users', [current.memberCount]) : tt('Confirm delete {0}', [current.name])"
          :disabled="busy"
          :remove="() => remove(current!.id)"
        />
        <span class="flex-1" />
        <UiButton
          size="md"
          variant="primary"
          :disabled="busy || !draft.name.trim()"
          @click="saveRole"
        >
          {{ !current ? tt('Create role') : tt('Save') }}
        </UiButton>
      </template>
    </SettingsAddDialog>
  </UiSettingsSection>
</template>
