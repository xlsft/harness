<script setup lang="ts">
import { useSubmissionLock } from '~/composables/forms/useFormSubmission'
import { errorText } from '~/lib/error'
import { useCodeHostAuthorization } from '~/composables/settings/useConnectionAuthorization'
import type { CliView, ConnectionView, GitLabConnectionInput, UserConnectionView, VcsApi } from '~/lib/vcs/types'

type Group = 'clis' | 'accounts'
type Host = 'github' | 'gitlab'

const vcsStore = useVcsStore()
const usersStore = useUsersStore()
const clis = ref<CliView[]>([])
const accounts = ref<UserConnectionView[]>([])
const connections = ref<ConnectionView[]>([])
const isAdmin = ref(false)
const error = ref('')
const authorization = useCodeHostAuthorization(refresh, error)

const GITLAB_EMPTY_DRAFT = { name: '', clientId: '', clientSecret: '', webhookSecret: '', accessToken: '', allowPrivateNetwork: false }
const gitlab = ref<Required<GitLabConnectionInput>>({ baseUrl: 'https://gitlab.com', ...GITLAB_EMPTY_DRAFT })
const github = ref<Parameters<VcsApi['gitHubManifest']>[0]>({ baseUrl: 'https://github.com', organization: '', appName: '' })

const state = ref<{
  loaded: Partial<Record<Group, boolean>>
  open: Partial<Record<Host, boolean>>
}>({ loaded: {}, open: {} })

// CLI and account requests settle independently. A successful sibling must retain the other's error.
async function load(group: Group, read: () => Promise<void>) {
  try {
    await read()
  } catch (cause) {
    error.value = errorText(cause)
  }
  state.value.loaded[group] = true
}

async function refresh() {
  if (!vcsStore.connected) return
  error.value = ''
  await Promise.all([
    load('clis', async () => {
      clis.value = await vcsStore.clis()
    }),
    load('accounts', async () => {
      const [rows, admin] = await Promise.all([vcsStore.userConnections(), usersStore.isAdmin().catch(() => false)])
      accounts.value = rows
      isAdmin.value = admin
      connections.value = admin ? await vcsStore.connections() : []
    })
  ])
}

const { run, pending } = useSubmissionLock()

function change(action: () => Promise<void>) {
  return run(async () => {
    error.value = ''
    try {
      await action()
      await refresh()
    } catch (cause) {
      error.value = errorText(cause)
    }
  })
}

const methods = {
  async registerGitHubApp() {
    if (await authorization.registerGitHubApp(github.value)) state.value.open.github = undefined
  },
  saveGitLab() {
    return change(async () => {
      const optional = (value: string) => value.trim() || undefined
      const draft = gitlab.value
      await vcsStore.putGitLab({
        name: draft.name.trim(), baseUrl: draft.baseUrl.trim(), allowPrivateNetwork: draft.allowPrivateNetwork,
        clientId: optional(draft.clientId), clientSecret: optional(draft.clientSecret),
        webhookSecret: optional(draft.webhookSecret), accessToken: optional(draft.accessToken)
      })
      gitlab.value = { baseUrl: draft.baseUrl, ...GITLAB_EMPTY_DRAFT }
      state.value.open.gitlab = undefined
    })
  },
  removeConnection(id: string) {
    return change(() => vcsStore.deleteConnection(id))
  }
}

const MONO: Record<string, string> = { github: 'github', gitlab: 'gitlab', gh: 'github', glab: 'gitlab' }
const signedIn = (c: CliView) => c.hosts.some(h => h.login && !h.problem)
const mono = (k: string) => MONO[k] ?? k.slice(0, 2).toUpperCase()
const credentials = computed<{
  key: Exclude<keyof GitLabConnectionInput, 'baseUrl' | 'name' | 'allowPrivateNetwork'>
  label: string
  type: 'text' | 'password'
  placeholder?: string
}[]>(() => [
  { key: 'clientId', label: tt('OAuth application id'), type: 'text' },
  { key: 'clientSecret', label: tt('OAuth application secret'), type: 'password' },
  { key: 'accessToken', label: tt('Group or project access token'), type: 'password', placeholder: tt('Group or project access token (optional)') },
  { key: 'webhookSecret', label: tt('Webhook secret'), type: 'password', placeholder: tt('Webhook secret (optional)') }
])
const presets = computed<{
  id: Host
  name: string
  description: string
  docsUrl: string
  label: string
  submit: () => Promise<void>
  action: string
  disabled: boolean
}[]>(() => [
  {
    id: 'github',
    name: tt('GitHub App'),
    description: tt('GitHub or GitHub Enterprise, through an app registered for your account or organization.'),
    docsUrl: 'https://docs.github.com/en/apps/creating-github-apps',
    label: tt('Register a GitHub App'),
    submit: methods.registerGitHubApp,
    action: tt('Register on GitHub'),
    disabled: false
  },
  {
    id: 'gitlab',
    name: tt('GitLab'),
    description: tt('GitLab.com or your own instance, with an OAuth application and an optional access token.'),
    docsUrl: 'https://docs.gitlab.com/integration/oauth_provider/',
    label: tt('Connect GitLab'),
    submit: methods.saveGitLab,
    action: tt('Connect'),
    disabled: pending.value || !gitlab.value.baseUrl.trim()
  }
])

onMounted(refresh)
</script>

<template>
  <UiSettingsSection
    :title="tt('Code hosting')"
    :description="tt('What opens pull requests, reads CI and follows reviews. A server connection goes first; the CLIs on this machine cover the rest.')"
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
      :title="tt('Your accounts')"
      :description="tt('You on the code hosts this server is connected to. Pull requests, comments and reviews go out under your name.')"
    >
      <div
        v-if="!state.loaded.accounts || !accounts.length"
        class="px-3 py-2.5 text-[12px] text-muted"
      >
        <template v-if="!state.loaded.accounts">
          {{ tt('Loading…') }}
        </template>
        <template v-else>
          {{ tt('The server has no code host connection yet.{0}', [isAdmin ? tt(' Add one below.') : tt(' An admin can add one.')]) }}
        </template>
      </div>
      <div
        v-for="(a, i) in accounts"
        :key="a.id"
        class="flex items-center gap-3 px-3 py-2.5"
        :class="{ 'border-t border-default': i > 0 }"
      >
        <UiMonogram
          :text="mono(a.kind)"
          :dim="a.state !== 'connected'"
        />
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="flex items-center gap-2 text-[12.5px] text-strong">
            {{ a.name || a.host }}
            <span
              v-if="a.state === 'connected'"
              class="text-[11px] text-ok"
            >{{ tt('connected') }}</span>
          </span>
          <span class="truncate text-[11.5px] text-muted">
            <template v-if="a.state === 'connected'">{{ tt('Signed in as {0} on {1}', [a.login, a.host]) }}</template>
            <template v-else-if="a.canWrite">{{ tt('Acts through the connection\'s access token on {0}', [a.host]) }}</template>
            <template v-else>{{ tt('Not connected to {0}', [a.host]) }}</template>
          </span>
        </span>
        <UiButton
          v-if="a.state === 'connected'"
          size="sm"
          tone="muted"
          :disabled="authorization.busy(a.id)"
          @click="authorization.disconnect(a)"
        >
          {{ tt('Disconnect') }}
        </UiButton>
        <UiButton
          v-else
          size="sm"
          :disabled="authorization.busy(a.id)"
          @click="authorization.connect(a)"
        >
          {{ authorization.busy(a.id) ? tt('Waiting for the browser') : tt('Connect') }}
        </UiButton>
      </div>
    </SettingsConnectionsGroup>

    <SettingsConnectionsGroup
      :title="tt('Local')"
      :description="tt('The gh and glab command-line tools here and the accounts they are signed in to. Used for hosts the server has no connection to.')"
    >
      <div
        v-if="!state.loaded.clis"
        class="px-3 py-2.5 text-[12px] text-muted"
      >
        {{ tt('Checking gh and glab…') }}
      </div>
      <div
        v-for="(c, i) in clis"
        :key="c.name"
        class="flex flex-col"
        :class="{ 'border-t border-default': i > 0 || !state.loaded.clis }"
      >
        <div class="flex items-center gap-3 px-3 py-2.5">
          <UiMonogram
            :text="mono(c.name)"
            :dim="!signedIn(c)"
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex items-center gap-2 text-[12.5px] text-strong">
              {{ c.name }}
              <span
                v-if="c.version"
                class="text-[11px] text-dimmed"
              >{{ c.version }}</span>
              <span
                v-if="signedIn(c) && !c.problem"
                class="text-[11px] text-ok"
              >{{ tt('signed in') }}</span>
            </span>
            <span
              class="text-[11.5px]"
              :class="c.problem ? 'text-warn' : 'truncate text-muted'"
            >
              <template v-if="c.problem">{{ c.problem }}</template>
              <template v-else-if="!c.installed">{{ tt('Not installed') }}</template>
              <template v-else-if="!c.hosts.length">{{ tt('Installed, not signed in. Run') }} <code>{{ c.loginCommand }}</code></template>
              <template v-else>{{ tt('{0} of {1} hosts signed in', [c.hosts.filter(h => h.login && !h.problem).length, c.hosts.length]) }}</template>
            </span>
          </span>
        </div>
        <!-- Every host the CLI knows, with who it is signed in as there or why it could not check. -->
        <div
          v-for="h in c.hosts"
          :key="h.host"
          class="flex items-center gap-2 border-t border-default py-1.5 pr-3 pl-[52px] text-[11.5px]"
        >
          <span
            class="size-1.5 shrink-0 rounded-full"
            :class="h.problem ? 'bg-bad' : h.login ? 'bg-ok' : 'bg-dimmed'"
          />
          <span class="shrink-0 text-strong">{{ h.host }}</span>
          <span
            class="min-w-0 truncate"
            :class="h.problem ? 'text-bad' : 'text-muted'"
            :title="h.problem || undefined"
          >
            <template v-if="h.problem">{{ h.problem }}</template>
            <template v-else-if="h.login">{{ tt('as {0}', [h.login]) }}</template>
            <template v-else>{{ tt('not signed in') }}</template>
          </span>
        </div>
      </div>
    </SettingsConnectionsGroup>

    <SettingsConnectionsGroup
      v-if="isAdmin"
      :title="tt('Global')"
      :description="tt('Everyone on this server can use these. Keys are stored on the server and never shown again.')"
    >
      <div
        v-for="c in connections"
        :key="c.id"
        class="flex items-center gap-3 border-b border-default px-3 py-2.5"
      >
        <UiMonogram :text="mono(c.kind)" />
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="flex items-center gap-2 text-[12.5px] text-strong">
            {{ c.name || c.baseUrl }}
            <span
              class="text-[11px]"
              :class="c.healthy ? 'text-ok' : 'text-bad'"
            >{{ c.healthy ? tt('healthy') : tt('not healthy') }}</span>
          </span>
          <span class="truncate text-[11.5px] text-muted">
            {{ tt('{0}; webhooks {1}', [c.healthy ? c.baseUrl : (c.lastError || c.baseUrl), c.webhooksOk ? tt('arriving') : tt('not seen lately')]) }}
          </span>
        </span>
        <UiButton
          v-if="c.installUrl"
          size="sm"
          @click="authorization.install(c)"
        >
          {{ tt('Install') }}
        </UiButton>
        <UiButton
          size="sm"
          tone="danger"
          :aria-label="tt('Remove {0}', [c.name || c.baseUrl])"
          :disabled="pending"
          @click="methods.removeConnection(c.id)"
        >
          {{ tt('Remove') }}
        </UiButton>
      </div>

      <div
        v-for="(preset, index) in presets"
        :key="preset.id"
        class="flex flex-col"
        :class="{ 'border-t border-default': index > 0 }"
      >
        <SettingsProviderPreset
          :monogram="preset.id"
          :name="preset.name"
          :description="preset.description"
          :docs-url="preset.docsUrl"
          :connected="false"
          :can-connect="!state.open[preset.id]"
          @connect="state.open[preset.id] = true"
        />
        <form
          v-if="state.open[preset.id]"
          :aria-label="preset.label"
          class="flex flex-col gap-2 px-3 pb-3 pl-[52px]"
          @submit.prevent="preset.submit()"
        >
          <template v-if="preset.id === 'github'">
            <UiInput
              v-model="github.baseUrl"
              aria-label="GitHub URL"
              placeholder="https://github.com"
            />
            <UiInput
              v-model="github.organization"
              :aria-label="tt('Organization')"
              :placeholder="tt('Organization (empty: your own account)')"
            />
            <UiInput
              v-model="github.appName"
              :aria-label="tt('App name')"
              :placeholder="tt('App name')"
            />
            <p class="m-0 text-[12px] text-muted">
              {{ tt('GitHub opens in a new tab to create the app; then install it, and Refresh here.') }}
            </p>
          </template>
          <template v-else>
            <UiInput
              v-model="gitlab.name"
              :aria-label="tt('Name')"
              :placeholder="tt('Name')"
            />
            <UiInput
              v-model="gitlab.baseUrl"
              aria-label="GitLab URL"
              placeholder="https://gitlab.com"
            />
            <UiInput
              v-for="field in credentials"
              :key="field.key"
              v-model="gitlab[field.key]"
              :aria-label="field.label"
              :type="field.type"
              :placeholder="field.placeholder ?? field.label"
              autocomplete="off"
            />
            <div class="flex items-center gap-2 text-[12px] text-muted">
              <UiToggle
                v-model="gitlab.allowPrivateNetwork"
                :label="tt('On a private network')"
              /> {{ tt('On a private network') }}
            </div>
          </template>
          <div class="flex gap-2">
            <UiButton
              type="submit"
              variant="primary"
              size="sm"
              :disabled="preset.disabled"
            >
              {{ preset.action }}
            </UiButton>
            <UiButton
              size="sm"
              tone="muted"
              @click="state.open[preset.id] = undefined"
            >
              {{ tt('Cancel') }}
            </UiButton>
          </div>
        </form>
      </div>
      <template #footer>
        <UiButton
          size="sm"
          tone="muted"
          class="mt-2 self-start"
          @click="refresh"
        >
          {{ tt('Refresh') }}
        </UiButton>
      </template>
    </SettingsConnectionsGroup>
  </UiSettingsSection>
</template>
