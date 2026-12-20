<script setup lang="ts">
import { useCodeHosts } from '~/composables/settings/useCodeHosts'
import { ProviderType, GetUserAuthStatusResponse_State as State, type UserConnection } from '~/gen/harness/vcs/v1/vcs_pb'

const props = defineProps<{ serverOnly?: boolean }>()
const {
  clis, presets, accounts, connections, isAdmin, error, loaded, open, gitlab, github, authorization, pending, removeConnection, refresh
} = useCodeHosts(props.serverOnly)

function describeProblem(problem: string) {
  if (/\b401\b|unauthorized/i.test(problem)) return tt('Sign in again')
  if (/\b403\b/i.test(problem)) return tt('Access denied')
  if (/dial tcp|no such host|timed out|connection refused/i.test(problem)) return tt('Host unreachable')
  return tt('Could not check account')
}

function describeAccount(account: UserConnection) {
  if (account.state === State.CONNECTED) return tt('Signed in as {0} on {1}', [account.login, account.host])
  if (account.canWrite) return tt('Acts through the connection\'s access token on {0}', [account.host])
  return tt('Not connected to {0}', [account.host])
}
</script>

<template>
  <UiSettingsSection
    :title="tt('Code hosting')"
    :description="tt('Connect repositories so the agent can open pull requests, check builds and follow reviews. Local command-line tools cover hosts without a server connection.')"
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
        v-if="!loaded.accounts || !accounts.length"
        class="px-3 py-2.5 text-[12px] text-muted"
      >
        <SettingsLoader
          v-if="!loaded.accounts"
          inline
        />
        <template v-else>
          {{ tt('The server has no code host connection yet.{0}', [isAdmin ? tt(' Add one below.') : tt(' An admin can add one.')]) }}
        </template>
      </div>
      <SettingsProviderPreset
        v-for="account in accounts"
        :key="account.connectionId"
        :monogram="account.type === ProviderType.GITLAB ? 'gitlab' : 'github'"
        :name="account.displayName || account.host"
        :connected="account.state === State.CONNECTED"
        :description="describeAccount(account)"
        :can-connect="false"
      >
        <template #actions>
          <UiButton
            v-if="account.state === State.CONNECTED"
            size="md"
            tone="muted"
            :disabled="authorization.busy(account.connectionId)"
            @click="authorization.disconnect(account)"
          >
            {{ tt('Disconnect') }}
          </UiButton>
          <UiButton
            v-else
            size="md"
            :disabled="authorization.busy(account.connectionId)"
            @click="authorization.connect(account)"
          >
            {{ authorization.busy(account.connectionId) ? tt('Waiting for the browser') : tt('Connect') }}
          </UiButton>
        </template>
      </SettingsProviderPreset>
    </SettingsConnectionsGroup>

    <SettingsConnectionsGroup
      v-if="!serverOnly"
      :title="tt('Local')"
      :description="tt('For repositories outside this server’s connections, the agent uses your accounts on this device.')"
    >
      <SettingsLoader
        v-if="!loaded.clis"
        inline
      />
      <div
        v-for="cli in clis"
        :key="cli.name"
        class="flex flex-col gap-3 p-4"
      >
        <div class="flex items-center gap-3">
          <UiMonogram
            icon="box"
            :text="cli.name === 'gh' ? 'github' : cli.name === 'glab' ? 'gitlab' : undefined"
            :dim="!cli.installed"
          />
          <div class="min-w-0 flex-1">
            <div class="text-[13px] font-medium text-strong">
              {{ cli.name === 'gh' ? 'GitHub CLI' : cli.name === 'glab' ? 'GitLab CLI' : cli.name }}
            </div>
            <div
              v-if="cli.version"
              class="text-[12px] text-muted"
              :title="cli.version"
            >
              {{ cli.name }} {{ cli.version.match(/\d+\.\d+\.\d+/)?.[0] || cli.version }}
            </div>
          </div>
          <span
            v-if="!cli.installed"
            class="text-[12px] text-muted"
          >{{ tt('Not installed') }}</span>
        </div>
        <p
          v-if="cli.installed && !cli.hosts.length && !cli.problem"
          class="m-0 text-[12px] text-muted"
        >
          {{ tt('To sign in, run this command in your terminal.') }}
          <code>{{ cli.loginCommand }}</code>
        </p>
        <div
          v-if="cli.hosts.length || cli.problem"
          class="divide-y divide-line rounded-box bg-default text-[12px]"
        >
          <details
            v-if="cli.problem"
            class="group"
          >
            <summary class="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-warn [&::-webkit-details-marker]:hidden">
              {{ tt('Could not check accounts') }}
              <UiIcon
                name="right"
                class="group-open:rotate-90"
              />
            </summary>
            <p class="m-0 px-3 pb-3 wrap-anywhere text-muted">
              {{ cli.problem }}
            </p>
          </details>
          <template
            v-for="host in cli.hosts"
            :key="host.host"
          >
            <details
              v-if="host.problem"
              class="group"
            >
              <summary class="flex cursor-pointer list-none items-center gap-2 rounded-box px-3 py-2 hover:bg-hover [&::-webkit-details-marker]:hidden">
                <span class="min-w-0 flex-1 wrap-anywhere text-strong">{{ host.host }}</span>
                <span class="text-warn">{{ describeProblem(host.problem) }}</span>
                <UiIcon
                  name="right"
                  :size="14"
                  class="text-muted group-open:rotate-90"
                />
              </summary>
              <p class="m-0 px-3 pb-3 wrap-anywhere text-muted">
                {{ host.problem }}
              </p>
            </details>
            <div
              v-else
              class="flex items-center justify-between gap-2 px-3 py-2 wrap-anywhere"
            >
              <span class="text-strong">{{ host.host }}</span>
              <span class="flex items-center gap-2 text-muted">
                <span
                  v-if="host.login"
                  class="size-1.5 shrink-0 rounded-full bg-ok"
                />
                {{ host.login || tt('Not signed in') }}
              </span>
            </div>
          </template>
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
        class="flex items-center gap-3 px-4 py-3"
      >
        <UiMonogram
          icon="box"
          :text="c.type === ProviderType.GITLAB ? 'gitlab' : 'github'"
        />
        <span class="flex min-w-0 flex-1 flex-col gap-0.5">
          <span class="flex items-center gap-2 text-[12.5px] text-strong">
            {{ c.displayName || c.baseUrl }}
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
          size="md"
          @click="authorization.install(c)"
        >
          {{ tt('Install') }}
        </UiButton>
        <SettingsProviderRemove
          :label="tt('Remove {0}', [c.displayName || c.baseUrl])"
          :disabled="pending"
          :target="c.displayName || c.baseUrl"
          :action="tt('Remove')"
          :warning="tt('This removes the connection for everyone on this server.')"
          :remove="() => removeConnection(c.id)"
        />
      </div>

      <div
        v-for="preset in presets"
        :key="preset.id"
        class="flex flex-col"
      >
        <SettingsProviderPreset
          :monogram="preset.id"
          :name="preset.name"
          :description="preset.description"
          :docs-url="preset.docsUrl"
          :connected="false"
          :can-connect="!open[preset.id]"
          @connect="open[preset.id] = true"
        />
        <SettingsProviderForm
          v-if="open[preset.id]"
          :aria-label="preset.label"
          :busy="preset.busy"
          :ready="preset.ready"
          :action="preset.action"
          :shared="false"
          :can-share="false"
          class="sm:pl-13"
          @submit="preset.submit"
          @cancel="open[preset.id] = undefined"
        >
          <template v-if="preset.id === 'github'">
            <UiField
              v-model="github.baseUrl"
              compact
              label="GitHub URL"
              placeholder="https://github.com"
            />
            <UiField
              v-model="github.organization"
              compact
              :label="tt('Organization')"
              :placeholder="tt('Organization (empty: your own account)')"
            />
            <UiField
              v-model="github.appName"
              compact
              :label="tt('App name')"
              :placeholder="tt('App name')"
            />
            <p class="m-0 text-[12px] text-muted">
              {{ tt('GitHub opens in a new tab to create the app; then install it, and Refresh here.') }}
            </p>
          </template>
          <SettingsConnectionsGitLab
            v-else
            v-model="gitlab"
          />
        </SettingsProviderForm>
      </div>
      <template #footer>
        <UiButton
          size="md"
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
