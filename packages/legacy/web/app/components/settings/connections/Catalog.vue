<script setup lang="ts">
import { useConnectionCatalog } from '~/composables/settings/useConnectionCatalog'
import { useTrackerAuthorization } from '~/composables/settings/useConnectionAuthorization'
import { AUTH_LABELS, TrackerConnectionScope, providerTile, type KnowledgeCapabilities, type KnowledgeConnection, type TrackerCapabilities, type TrackerConnection } from '~/lib/issues/types'
import { PROVIDER_LOGOS } from '~/utils/providerLogos'

type Connection = TrackerConnection | KnowledgeConnection

const props = defineProps<{ variant: 'tracker' | 'knowledge', serverOnly?: boolean }>()
const { groups, trackers, pending, error, refresh, toggle, remove } = useConnectionCatalog(props.variant)
const { notes, authorize, test } = useTrackerAuthorization(props.variant, refresh)
const editor = ref<{ scope: TrackerConnectionScope, provider: string, connection?: Connection }>()
const picking = ref<TrackerConnectionScope>()
const directory = useTrackersStore()
watch(() => directory.connection, () => {
  editor.value = undefined
  picking.value = undefined
}, { flush: 'sync' })
const knowledge = props.variant === 'knowledge'

function describeProvider(capability?: TrackerCapabilities | KnowledgeCapabilities) {
  if (!capability) return knowledge ? tt('No longer offered here') : tt('No longer offered by this server')
  const ways = capability.authMethods.map(m => AUTH_LABELS[m]).filter(Boolean).join(', ')
  if (!('borrowFrom' in capability)) return tt('Issues for boards; sign-in: {0}.', [ways])
  const borrow = capability.borrowFrom.map(id => trackers.value.providers.find(p => p.provider === id)?.displayName ?? id).join(', ')
  let signIn = tt('sign-in: {0}', [ways])
  if (borrow) signIn = ways ? tt('sign-in: {0}, or that of a {1} connection', [ways, borrow]) : tt('sign-in of a {0} connection', [borrow])
  return [capability.description, signIn].filter(Boolean).join(' · ')
}

function describe(connection: Connection) {
  const source = 'query' in connection ? connection : undefined
  const signIn = source?.borrow?.id
    ? tt('signs in as {0}', [source.borrowName || source.borrow.id])
    : [connection.baseUrl, connection.auth ? AUTH_LABELS[connection.auth] : ''].filter(Boolean).join(' · ')
  return [connection.capabilities?.displayName, signIn, source?.query].filter(Boolean).join(' · ')
}

function status(connection: Connection) {
  const note = notes.value[connection.id]
  if (note) return note
  if (!connection.enabled) return tt('Disabled')
  return connection.lastError || (connection.healthy ? tt('Working') : tt('Not tested yet'))
}

function describeScope(local: boolean) {
  return local
    ? tt('Only on this device. Credentials stay in your keychain, even when you connect over a VPN.')
    : knowledge
      ? tt('Everyone on this server can search these sources. Credentials stay on the server.')
      : tt('Everyone on this server can use these trackers on their boards. Credentials stay on the server.')
}

const sections = computed(() => groups.value.filter(group => !props.serverOnly || group.scope !== TrackerConnectionScope.DEVICE).map(({ scope, editable, providers }) => {
  const local = scope === TrackerConnectionScope.DEVICE
  return {
    scope, editable, offered: providers.some(item => item.capability), title: local ? tt('Local') : tt('Global'), description: describeScope(local),
    providers: providers.map(({ provider, capability, connections }) => {
      const name = capability?.displayName ?? provider
      const draft = editor.value?.scope === scope && editor.value.provider === provider ? editor.value : undefined
      return {
        provider, name, capability, connections, draft,
        monogram: providerTile(capability?.logo ?? '', name, PROVIDER_LOGOS),
        description: describeProvider(capability)
      }
    })
  }
}))
</script>

<template>
  <UiSettingsSection
    :title="knowledge ? tt('Knowledge sources') : tt('Issue trackers')"
    :description="knowledge
      ? tt('Give the agent access to current wiki pages and documentation. Pages are read on demand without storing a copy.')
      : tt('Bring issues into your boards and keep their status in sync as work moves between stages.')"
  >
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <SettingsConnectionsGroup
      v-for="group in sections"
      :key="group.scope"
      :title="group.title"
      :description="group.description"
    >
      <template #actions>
        <SettingsAddButton
          v-if="group.editable && group.offered"
          :label="tt('Add provider')"
          @click="picking = group.scope"
        />
      </template>
      <p
        v-if="!group.providers.some(item => item.connections.length)"
        class="m-0 p-5 text-center text-[12px] text-muted"
      >
        {{ knowledge ? tt('No knowledge sources connected yet.') : tt('No issue trackers connected yet.') }}
      </p>
      <SettingsAddDialog
        v-if="group.editable && picking === group.scope && !editor"
        :title="tt('Add provider')"
        @close="picking = undefined"
      >
        <p class="set-sub">
          {{ group.title }} · {{ group.description }}
        </p>
        <template
          v-for="item in group.providers"
          :key="item.provider"
        >
          <SettingsProviderEntry
            v-if="item.capability"
            :logo="item.monogram"
            :name="item.name"
            @click="editor = { scope: group.scope, provider: item.provider }"
          />
        </template>
      </SettingsAddDialog>
      <template
        v-for="item in group.providers"
        :key="item.provider"
      >
        <SettingsConnectionsRow
          v-for="c in item.connections"
          :key="c.id"
          :connection="c"
          :monogram="item.monogram"
          :description="describe(c)"
          :status="item.capability ? status(c) : item.description"
          :editable="group.editable"
          :pending="pending(c.id)"
          :remove="() => remove(c)"
          @authorize="authorize(c)"
          @test="test(c)"
          @edit="editor = { scope: c.scope, provider: c.provider, connection: c }"
          @toggle="toggle(c)"
        />
        <SettingsAddDialog
          v-if="item.draft && group.editable"
          :title="item.name"
          :back="!item.draft.connection"
          @back="editor = undefined"
          @close="editor = undefined; picking = undefined"
        >
          <p class="set-sub">
            {{ group.title }} · {{ item.description }}
          </p>
          <AppExternalLink
            v-if="item.capability?.docsUrl"
            :href="item.capability.docsUrl"
            class="mb-3 inline-flex"
          >
            {{ tt('Docs') }}
          </AppExternalLink>
          <SettingsConnectionsForm
            :key="item.draft.connection?.id"
            v-bind="item.draft"
            :variant="variant"
            :capability="item.capability"
            :trackers="trackers.connections"
            :refresh="refresh"
            @close="editor = undefined; picking = undefined"
          />
        </SettingsAddDialog>
      </template>
    </SettingsConnectionsGroup>
  </UiSettingsSection>
</template>
