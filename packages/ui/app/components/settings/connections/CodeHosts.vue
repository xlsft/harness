<script setup lang="ts">
import { useCodeHosts } from '~/composables/settings/useCodeHosts'
import { ProviderType, GetUserAuthStatusResponse_State as State, type UserConnection } from '~/gen/harness/vcs/v1/vcs_pb'

const {
  clis, presets, accounts, connections, isAdmin, error, loaded, open, gitlab, github, authorization, pending, removeConnection, refresh
} = useCodeHosts()

const MONO: Record<string, string> = { github: 'github', gitlab: 'gitlab', gh: 'github', glab: 'gitlab' }
const signedIn = computed<number[]>(() => clis.value.map(cli => cli.hosts.filter(host => host.login && !host.problem).length))
const mono = (k: string) => MONO[k] ?? k.slice(0, 2).toUpperCase()
function describeAccount(account: UserConnection) {
  if (account.state === State.CONNECTED) return tt('Signed in as {0} on {1}', [account.login, account.host])
  if (account.canWrite) return tt('Acts through the connection\'s access token on {0}', [account.host])
  return tt('Not connected to {0}', [account.host])
}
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
        v-if="!loaded.accounts || !accounts.length"
        class="px-3 py-2.5 text-[12px] text-muted"
      >
        <template v-if="!loaded.accounts">
          {{ tt('Loading…') }}
        </template>
        <template v-else>
          {{ tt('The server has no code host connection yet.{0}', [isAdmin ? tt(' Add one below.') : tt(' An admin can add one.')]) }}
        </template>
      </div>
      <SettingsProviderPreset
        v-for="(account, index) in accounts"
        :key="account.connectionId"
        :class="{ 'border-t border-default': index > 0 }"
        :monogram="account.type === ProviderType.GITLAB ? 'gitlab' : 'github'"
        :name="account.displayName || account.host"
        :connected="account.state === State.CONNECTED"
        :description="describeAccount(account)"
        :can-connect="false"
      >
        <template #actions>
          <UiButton
            v-if="account.state === State.CONNECTED"
            size="sm"
            tone="muted"
            :disabled="authorization.busy(account.connectionId)"
            @click="authorization.disconnect(account)"
          >
            {{ tt('Disconnect') }}
          </UiButton>
          <UiButton
            v-else
            size="sm"
            :disabled="authorization.busy(account.connectionId)"
            @click="authorization.connect(account)"
          >
            {{ authorization.busy(account.connectionId) ? tt('Waiting for the browser') : tt('Connect') }}
          </UiButton>
        </template>
      </SettingsProviderPreset>
    </SettingsConnectionsGroup>

    <SettingsConnectionsGroup
      :title="tt('Local')"
      :description="tt('The gh and glab command-line tools here and the accounts they are signed in to. Used for hosts the server has no connection to.')"
    >
      <div
        v-if="!loaded.clis"
        class="px-3 py-2.5 text-[12px] text-muted"
      >
        {{ tt('Checking gh and glab…') }}
      </div>
      <div
        v-for="(c, i) in clis"
        :key="c.name"
        class="flex flex-col"
        :class="{ 'border-t border-default': i > 0 || !loaded.clis }"
      >
        <div class="flex items-center gap-3 px-3 py-2.5">
          <UiMonogram
            :text="mono(c.name)"
            :dim="!signedIn[i]"
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex items-center gap-2 text-[12.5px] text-strong">
              {{ c.name }}
              <span
                v-if="c.version"
                class="text-[11px] text-dimmed"
              >{{ c.version }}</span>
              <span
                v-if="signedIn[i] && !c.problem"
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
              <template v-else>{{ tt('{0} of {1} hosts signed in', [signedIn[i], c.hosts.length]) }}</template>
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
        <UiMonogram :text="c.type === ProviderType.GITLAB ? 'gitlab' : 'github'" />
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
          size="sm"
          @click="authorization.install(c)"
        >
          {{ tt('Install') }}
        </UiButton>
        <UiButton
          size="sm"
          tone="danger"
          :aria-label="tt('Remove {0}', [c.displayName || c.baseUrl])"
          :disabled="pending"
          @click="removeConnection(c.id)"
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
