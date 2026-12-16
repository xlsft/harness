<script setup lang="ts">
// Roles (docs/design/roles.md): the built-ins and the organization's custom roles, each a set of permissions from the
// server's fixed catalog. Built-ins are shown read-only; a custom role can be changed by whoever holds roles.write and
// every permission it grants. The server enforces all of it; this only offers what it would accept.
import { useDirectoryEditor } from '~/composables/users/useDirectoryEditor'
import type { PermissionView, RoleInput, RoleView } from '~/lib/enterprise/types'

const enterpriseStore = useEnterpriseStore()
const access = useAccess()
const shared = useRoles()

const roles = ref<RoleView[]>([])
const permissions = ref<PermissionView[]>([])
const loading = ref<boolean>(true)
const { save, remove, select, toggle, refresh, error, pending: busy, open, confirming } = useDirectoryEditor(
  load, id => enterpriseStore.deleteRole(id, true)
)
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

async function load() {
  if (!enterpriseStore.connected) return
  const [rows, catalog] = await Promise.all([shared.refresh(), enterpriseStore.listPermissions()])
  if (!rows) return
  roles.value = rows
  permissions.value = catalog
}

onMounted(async () => {
  await access.load()
  await refresh()
  loading.value = false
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
    if (draft.value === current) select(saved.id)
  })
}

// A new role shows as a last row until it is created.
const rows = computed<RoleView[]>(() => open.value === 'new'
  ? [...roles.value, { id: 'new', name: tt('New role'), description: '', builtin: false, editable: true, permissions: [], memberCount: 0 }]
  : roles.value)

const editable = (role: RoleView) => role.editable && canWrite.value
const grantable = (id: string) => access.can(id) || draft.value.permissions.includes(id)
</script>

<template>
  <UiSettingsSection
    :title="tt('Roles')"
    :description="tt('A role is a set of administration permissions. Everyone uses the product the same way; roles decide who administers the server. Built-in roles cannot be changed. You can grant only permissions you hold yourself.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <div
      v-if="canWrite"
      class="mb-2"
    >
      <UiButton
        size="sm"
        :disabled="busy || loading"
        @click="edit()"
      >
        {{ tt('New role') }}
      </UiButton>
    </div>

    <p
      v-if="loading"
      class="m-0 text-[12px] text-muted"
    >
      {{ tt('Loading…') }}
    </p>
    <div
      v-else
      class="overflow-hidden border border-default"
    >
      <UiDisclosureRow
        v-for="r in rows"
        :key="r.id"
        :expanded="open === r.id"
        @toggle="edit(r)"
      >
        <template #summary>
          <span class="min-w-0 flex-1 truncate text-strong">{{ r.name }}</span>
          <span
            v-if="r.builtin"
            class="border border-default px-1 text-[10.5px] text-muted"
          >{{ tt('Built-in') }}</span>
          <span
            v-if="r.id !== 'new'"
            class="text-[11.5px] text-dimmed"
          >{{ tt('{0} permissions', [r.permissions.length]) }} · {{ r.memberCount }} {{ r.memberCount === 1 ? tt('member') : tt('members') }}</span>
        </template>
        <template v-if="editable(r)">
          <UiField
            v-model="draft.name"
            :label="tt('Name')"
            :aria-label="tt('Role name')"
            class="max-w-[320px]"
          />
          <UiField
            v-model="draft.description"
            :label="tt('Description')"
            :aria-label="tt('Role description')"
          />
        </template>
        <p
          v-else-if="r.description"
          class="m-0 text-toned"
        >
          {{ r.description }}
        </p>

        <div
          v-for="a in areas"
          :key="a.area"
          class="flex flex-col gap-1"
        >
          <span class="text-[11.5px] font-semibold text-strong">{{ a.label }}</span>
          <label
            v-for="p in a.permissions"
            :key="p.id"
            class="flex items-start gap-2 text-toned"
            :title="p.id"
          >
            <input
              type="checkbox"
              class="mt-[3px]"
              :checked="editable(r) ? draft.permissions.includes(p.id) : r.permissions.includes(p.id)"
              :disabled="!editable(r) || busy || !grantable(p.id)"
              @change="togglePermission(p.id)"
            >
            <span>{{ p.label }}<span
              v-if="p.description"
              class="text-dimmed"
            > · {{ p.description }}</span></span>
          </label>
        </div>

        <div
          v-if="editable(r)"
          class="flex flex-wrap items-center gap-2"
        >
          <UiButton
            size="sm"
            variant="primary"
            :disabled="busy || !draft.name.trim()"
            @click="saveRole"
          >
            {{ r.id === 'new' ? tt('Create role') : tt('Save') }}
          </UiButton>
          <span class="flex-1" />
          <UiButton
            v-if="r.id !== 'new'"
            size="sm"
            tone="danger"
            :disabled="busy"
            @click="remove(r.id)"
          >
            {{ confirming === r.id ? (r.memberCount ? tt('Confirm: {0} members become users', [r.memberCount]) : tt('Confirm delete {0}', [r.name])) : tt('Delete role') }}
          </UiButton>
        </div>
      </UiDisclosureRow>
    </div>
  </UiSettingsSection>
</template>
