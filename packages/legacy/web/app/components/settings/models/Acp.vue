<script setup lang="ts">
import { useCopyText } from '~/composables/platform/useCopyText'
import { useAcpRegistry } from '~/composables/settings/useAcpRegistry'
import { AcpAuthMethod_Kind, AcpAuthState, AcpModelsStatus, type AcpAgent } from '~/gen/harness/agent/v1/acp_pb'
import { formatPercent, formatResetIn } from '~/lib/limits/format'

const props = defineProps<{ agentId?: string }>()

const copyText = useCopyText({ color: 'neutral' })
const {
  filter, loading, offline, error, installed, others,
  load, install, authenticate, uninstall
} = useAcpRegistry()

const selected = ref<string | undefined>(props.agentId)
const rows = computed(() => [...installed.value.filter(row => row.agent.name.toLowerCase().includes(filter.value.trim().toLowerCase())), ...others.value])
const current = computed(() => rows.value.find(row => row.agent.id === selected.value))
const icon = (a: AcpAgent) => a.iconSvg ? `url("data:image/svg+xml;utf8,${encodeURIComponent(a.iconSvg)}")` : ''
function stateText(a: AcpAgent) {
  if (!a.available) return a.unavailableReason || 'unavailable'
  if (a.authState === AcpAuthState.REQUIRED) return 'sign-in needed'
  if (a.authState === AcpAuthState.AUTHENTICATED) return 'signed in'
  return 'ready'
}
// The agent's models as the client knows them, for the installed agent's row.
function modelsText(a: AcpAgent) {
  const names = a.models.map(m => m.name).join(', ')
  switch (a.modelsStatus) {
    case AcpModelsStatus.PROBING: return names ? `${names} · checking…` : 'Finding models…'
    case AcpModelsStatus.FAILED: return `${names ? `${names} · ` : ''}could not read its models: ${a.modelsError}`
    case AcpModelsStatus.OK: return names
    default: return ''
  }
}
function resets(at: string) {
  const d = formatResetIn(at)
  return d ? `resets in ${d}` : ''
}
</script>

<template>
  <section
    :aria-label="tt('ACP providers')"
    class="flex min-h-0 flex-1 flex-col"
  >
    <SettingsProviderFilter
      v-if="!current"
      v-model="filter"
      refreshable
      :refreshing="loading"
      @refresh="load(true)"
    />
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
      :dismiss-label="tt('Dismiss')"
      @dismiss="error = ''"
    >
      {{ error }}
    </UiNotice>
    <SettingsLoader
      v-if="loading"
      inline
    />

    <div
      v-else-if="!current"
      class="min-h-0 flex-1 overflow-y-auto px-3 pb-2"
    >
      <p
        v-if="offline"
        class="p-2 text-xs text-muted"
      >
        {{ tt('Offline · cached registry') }}
      </p>
      <SettingsProviderEntry
        v-for="{ agent } in rows"
        :key="agent.id"
        :name="agent.name"
        :mask="icon(agent)"
        icon="agent"
        @click="selected = agent.id"
      />
      <p
        v-if="!rows.length"
        class="p-3 text-xs text-muted"
      >
        {{ tt('No available providers match.') }}
      </p>
    </div>
    <div
      v-else
      class="min-h-0 flex-1 overflow-y-auto px-5 pb-4"
    >
      <div class="flex items-center gap-2 py-3">
        <UiIconButton
          icon="arrow-left"
          :label="tt('Back')"
          @click="selected = undefined"
        />
        <span class="text-sm text-strong">{{ tt('ACP providers') }}</span>
      </div>
      <div
        v-for="{ agent: a, busy, progress, login } in [current]"
        :key="a.id"
        class="flex flex-col"
      >
        <div class="flex items-center gap-3 px-2 py-2">
          <span
            v-if="a.iconSvg"
            aria-hidden="true"
            class="size-7 shrink-0 text-strong [mask-position:center] [mask-repeat:no-repeat] [mask-size:16px]"
            :style="{ maskImage: icon(a), backgroundColor: 'currentColor' }"
          />
          <UiMonogram
            v-else
            icon="agent"
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex items-center gap-2 text-[12.5px] text-strong">
              {{ a.name }}
              <span
                class="text-[11px]"
                :class="a.authState === AcpAuthState.REQUIRED || !a.available ? 'text-warn' : 'text-ok'"
              >{{ a.installed ? stateText(a) : a.latestVersion }}</span>
              <span class="text-[11px] text-muted">{{ a.installedVersion }}</span>
            </span>
            <span class="text-xs text-muted">{{ a.available ? a.description : a.unavailableReason }}</span>
            <span
              v-if="modelsText(a)"
              class="truncate text-[11.5px]"
              :class="a.modelsStatus === AcpModelsStatus.FAILED ? 'text-warn' : 'text-muted'"
              :title="modelsText(a)"
            >{{ modelsText(a) }}</span>
          </span>
          <UiButton
            v-if="a.installed && a.updateAvailable && !progress"
            size="md"
            :disabled="busy"
            @click="install(a.id, true)"
          >
            {{ tt('Update to {0}', [a.latestVersion]) }}
          </UiButton>
          <UiButton
            v-if="!a.installed"
            size="md"
            variant="primary"
            :disabled="busy || !a.available"
            @click="install(a.id)"
          >
            {{ tt('Install') }}
          </UiButton>
          <SettingsProviderRemove
            v-else
            :disabled="busy"
            :target="a.name"
            :action="tt('Uninstall')"
            :warning="tt('This uninstalls the agent from this device.')"
            :remove="() => uninstall(a.id)"
          />
        </div>

        <div
          v-if="progress"
          class="flex items-center gap-2 py-2 pr-3 pl-[52px] text-[11.5px] text-muted"
        >
          <span class="min-w-0 flex-1 truncate">{{ progress.text }}</span>
          <span class="h-1 w-[110px] bg-raised"><span
            class="block h-full bg-accent"
            :style="{ width: `${progress.percent}%` }"
          /></span>
        </div>

        <!-- Sign-in -->
        <div
          v-if="a.authState === AcpAuthState.REQUIRED && a.authMethods.length"
          class="flex flex-col gap-2 border-t border-default py-2.5 pr-3 pl-[52px] text-[12px]"
        >
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-muted">{{ tt('Sign in with') }}</span>
            <UiButton
              v-for="m in a.authMethods"
              :key="m.id"
              size="md"
              :title="m.description"
              :disabled="busy"
              @click="authenticate(a, m)"
            >
              {{ m.name }}<template v-if="m.kind === AcpAuthMethod_Kind.TERMINAL">
                {{ tt('(terminal)') }}
              </template>
            </UiButton>
          </div>
          <div
            v-if="login"
            class="flex flex-col gap-1.5"
          >
            <template v-if="login.line">
              <span class="text-muted">{{ tt('Run this in a terminal and finish the login there:') }}</span>
              <code class="flex items-center gap-2 border border-default bg-surface px-2.5 py-1.5 font-mono text-[11.5px] text-strong">
                <span class="min-w-0 flex-1 truncate">{{ login.line }}</span>
                <UiIconButton
                  icon="copy"
                  label="Copy command"
                  :size="26"
                  :icon-size="12"
                  @click="copyText(login.line, tt('Command copied'))"
                />
              </code>
            </template>
            <span
              v-if="login.env.length"
              class="text-muted"
            >{{ tt('Set {0} in the folder\'s environment (Edit environment).', [login.env.join(', ')]) }}</span>
            <div>
              <UiButton
                size="md"
                variant="primary"
                :disabled="busy"
                @click="authenticate(a)"
              >
                {{ tt('Check again') }}
              </UiButton>
            </div>
          </div>
        </div>

        <!-- Subscription limits the agent reports -->
        <div
          v-if="a.limits?.windows.length"
          class="flex flex-col gap-1.5 border-t border-default py-2.5 pr-3 pl-[52px] text-[11.5px]"
        >
          <span
            v-if="a.limits.planName"
            class="text-muted"
          >{{ tt('Plan {0}', [a.limits.planName]) }}</span>
          <div
            v-for="w in a.limits.windows"
            :key="w.label"
            class="flex items-center gap-2"
          >
            <span class="w-14 shrink-0 text-muted">{{ w.label }}</span>
            <span class="h-1 flex-1 bg-raised"><span
              class="block h-full"
              :class="w.usedPercent >= 90 ? 'bg-bad' : w.usedPercent >= 70 ? 'bg-warn' : 'bg-accent'"
              :style="{ width: `${Math.min(100, w.usedPercent)}%` }"
            /></span>
            <span class="w-11 shrink-0 text-right text-strong tabular-nums">{{ formatPercent(w.usedPercent) }}</span>
            <span class="w-24 shrink-0 text-muted">{{ resets(w.resetsAt) }}</span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
