<script setup lang="ts">
import { useCopyText } from '~/composables/platform/useCopyText'
import { errorText } from '~/lib/error'
import { AcpAuthMethod_Kind, AcpAuthState, AcpModelsStatus, type AcpAgent, type AcpAuthMethod } from '~/lib/acp/types'
import { formatPercent, formatResetIn } from '~/lib/limits/format'

const acpStore = useAcpStore()
const store = useSessionStore()
const toast = useToast()
const copyText = useCopyText({ color: 'neutral' })
const state = ref<{ offline?: boolean, loading?: boolean, error?: string, browsing?: boolean }>({ loading: true })
const filter = ref<string>('')
const pendingLogin = ref<{ agentId: string, line: string, env: string[] }>()
const progress = reactive<Record<string, { pct: number, text: string }>>({})

async function load(refresh = false) {
  try {
    const next = await store.refreshAcpAgents({ refresh })
    if (next) state.value.offline = !!next.registryError
    state.value.error = undefined
  } catch (e) {
    state.value.error = errorText(e)
  } finally {
    state.value.loading = undefined
  }
}

async function install(a: AcpAgent, update = false) {
  progress[a.id] = { pct: 0, text: 'Starting…' }
  try {
    const call = update ? acpStore.updateAgent : acpStore.installAgent
    const next = await call(a.id, (p) => {
      progress[a.id] = { pct: p.bytesTotal ? Number(p.bytesDone) / Number(p.bytesTotal) : progress[a.id]?.pct ?? 0, text: p.message }
    })
    store.putAcpAgent(next)
  } catch (e) {
    state.value.error = errorText(e)
  } finally {
    Reflect.deleteProperty(progress, a.id)
  }
}

async function uninstall(a: AcpAgent) {
  try {
    store.putAcpAgent(await acpStore.uninstallAgent(a.id))
  } catch (e) {
    state.value.error = errorText(e)
  }
}

async function authenticate(agent: AcpAgent, method?: AcpAuthMethod) {
  const agentId = agent.id
  try {
    const result = await acpStore.authenticate(method ? { agentId, methodId: method.id } : { agentId, verify: true })
    if (result.agent) store.putAcpAgent(result.agent)
    if (result.authenticated) {
      pendingLogin.value = undefined
      if (method) toast.add({ title: tt('Signed in to {0}', [agent.name]), color: 'neutral' })
    } else if (!method) {
      toast.add({ title: tt('Not signed in yet'), description: tt('Finish the login, then check again.'), color: 'neutral' })
    } else if (result.terminal || result.envVars.length) {
      pendingLogin.value = { agentId, line: result.terminal?.shellLine ?? '', env: result.envVars }
    }
  } catch (e) {
    state.value.error = errorText(e)
  }
}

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

const installed = computed<AcpAgent[]>(() => store.acpAgents.filter(a => a.installed))
const others = computed<AcpAgent[]>(() => {
  const q = filter.value.trim().toLowerCase()
  return store.acpAgents.filter(a => !a.installed && (!q || `${a.name} ${a.id} ${a.description}`.toLowerCase().includes(q)))
})

onMounted(() => load())
</script>

<template>
  <section
    :aria-label="tt('Agents')"
    class="mb-8 flex flex-col"
  >
    <div class="mb-1 flex items-center gap-2">
      <h3 class="m-0 flex-1 text-[13px] font-semibold text-strong">
        {{ tt('Agents') }}
      </h3>
      <UiButton
        size="sm"
        @click="load(true)"
      >
        {{ tt('Refresh') }}
      </UiButton>
    </div>
    <p class="m-0 mb-3 text-[12px] text-muted">
      {{ tt('Agent CLIs that run a whole session on your own subscription, through the Agent Client Protocol. Installed and signed in on this computer only; their limits are visible to you alone.') }}
    </p>

    <UiNotice
      v-if="state.error"
      variant="error"
      appearance="outline"
      class="mb-3"
      :dismiss-label="tt('Dismiss')"
      @dismiss="state.error = undefined"
    >
      {{ state.error }}
    </UiNotice>
    <p
      v-if="state.loading"
      class="m-0 py-2 text-[12.5px] text-muted"
    >
      {{ tt('Loading the registry…') }}
    </p>

    <div
      v-else
      class="overflow-hidden border border-default"
    >
      <div
        v-for="(a, i) in installed"
        :key="a.id"
        class="flex flex-col"
        :class="i > 0 && 'border-t border-default'"
      >
        <div class="flex items-center gap-3 px-3 py-2.5">
          <span
            v-if="a.iconSvg"
            aria-hidden="true"
            class="size-7 shrink-0 text-strong [mask-position:center] [mask-repeat:no-repeat] [mask-size:16px]"
            :style="{ maskImage: icon(a), backgroundColor: 'currentColor' }"
          />
          <SettingsMonogram
            v-else
            :text="a.name.slice(0, 2).toUpperCase()"
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="flex items-center gap-2 text-[12.5px] text-strong">
              {{ a.name }}
              <span
                class="text-[11px]"
                :class="a.authState === AcpAuthState.REQUIRED || !a.available ? 'text-warn' : 'text-ok'"
              >{{ stateText(a) }}</span>
              <span class="text-[11px] text-muted">{{ a.installedVersion }}</span>
            </span>
            <span class="truncate text-[11.5px] text-muted">{{ a.description }}</span>
            <span
              v-if="modelsText(a)"
              class="truncate text-[11.5px]"
              :class="a.modelsStatus === AcpModelsStatus.FAILED ? 'text-warn' : 'text-muted'"
              :title="modelsText(a)"
            >{{ modelsText(a) }}</span>
          </span>
          <UiButton
            v-if="a.updateAvailable && !progress[a.id]"
            size="sm"
            @click="install(a, true)"
          >
            {{ tt('Update to {0}', [a.latestVersion]) }}
          </UiButton>
          <UiButton
            size="sm"
            tone="danger"
            :disabled="!!progress[a.id]"
            @click="uninstall(a)"
          >
            {{ tt('Uninstall') }}
          </UiButton>
        </div>

        <div
          v-if="progress[a.id]"
          class="flex items-center gap-2 py-2 pr-3 pl-[52px] text-[11.5px] text-muted"
        >
          <span class="min-w-0 flex-1 truncate">{{ progress[a.id]!.text }}</span>
          <span class="h-1 w-[110px] bg-raised"><span
            class="block h-full bg-accent"
            :style="{ width: `${Math.round(progress[a.id]!.pct * 100)}%` }"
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
              size="sm"
              :title="m.description"
              @click="authenticate(a, m)"
            >
              {{ m.name }}<template v-if="m.kind === AcpAuthMethod_Kind.TERMINAL">
                {{ tt('(terminal)') }}
              </template>
            </UiButton>
          </div>
          <div
            v-if="pendingLogin?.agentId === a.id"
            class="flex flex-col gap-1.5"
          >
            <template v-if="pendingLogin.line">
              <span class="text-muted">{{ tt('Run this in a terminal and finish the login there:') }}</span>
              <code class="flex items-center gap-2 border border-default bg-surface px-2.5 py-1.5 font-mono text-[11.5px] text-strong">
                <span class="min-w-0 flex-1 truncate">{{ pendingLogin.line }}</span>
                <UiIconButton
                  icon="copy"
                  label="Copy command"
                  :size="26"
                  :icon-size="12"
                  @click="copyText(pendingLogin.line, tt('Command copied'))"
                />
              </code>
            </template>
            <span
              v-if="pendingLogin.env.length"
              class="text-muted"
            >{{ tt('Set {0} in the folder\'s environment (Edit environment).', [pendingLogin.env.join(', ')]) }}</span>
            <div>
              <UiButton
                size="sm"
                variant="primary"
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

      <!-- The registry -->
      <div
        class="flex flex-col"
        :class="installed.length > 0 && 'border-t border-default'"
      >
        <button
          type="button"
          class="flex items-center gap-3 px-3 py-2.5 text-left hover:bg-hover"
          :aria-expanded="!!state.browsing"
          @click="state.browsing = !state.browsing"
        >
          <SettingsMonogram
            icon="plus"
            dim
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="text-[12.5px] text-strong">{{ tt('Add an agent') }}</span>
            <span class="truncate text-[11.5px] text-muted">{{ tt('{0} in the ACP registry', [others.length]) }}<template v-if="state.offline">
              {{ tt('· offline, from the cache') }}
            </template></span>
          </span>
          <UiIcon
            name="right"
            :size="12"
            class="shrink-0 text-muted transition-transform"
            :class="state.browsing && 'rotate-90'"
          />
        </button>
        <template v-if="state.browsing">
          <div class="border-t border-default px-3 py-2">
            <input
              v-model="filter"
              :placeholder="tt('Filter agents')"
              :aria-label="tt('Filter agents')"
              class="h-8 w-full border border-accented bg-default px-2.5 text-[12.5px] text-strong outline-none focus:border-accent"
            >
          </div>
          <ul class="m-0 flex max-h-[320px] list-none flex-col overflow-y-auto p-0">
            <li
              v-for="a in others"
              :key="a.id"
              class="flex items-center gap-3 border-t border-default px-3 py-2 text-[12px]"
            >
              <span
                v-if="a.iconSvg"
                aria-hidden="true"
                class="size-7 shrink-0 text-muted [mask-position:center] [mask-repeat:no-repeat] [mask-size:16px]"
                :style="{ maskImage: icon(a), backgroundColor: 'currentColor' }"
              />
              <SettingsMonogram
                v-else
                :text="a.name.slice(0, 2).toUpperCase()"
                dim
              />
              <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                <span class="flex items-center gap-2 text-strong">{{ a.name }}<span class="text-[11px] text-muted">{{ a.latestVersion }}</span></span>
                <span class="truncate text-[11.5px] text-muted">{{ a.available ? a.description : a.unavailableReason }}</span>
              </span>
              <span
                v-if="progress[a.id]"
                class="h-1 w-[90px] shrink-0 bg-raised"
              ><span
                class="block h-full bg-accent"
                :style="{ width: `${Math.round(progress[a.id]!.pct * 100)}%` }"
              /></span>
              <UiButton
                v-else
                size="sm"
                :disabled="!a.available"
                @click="install(a)"
              >
                {{ tt('Install') }}
              </UiButton>
            </li>
          </ul>
        </template>
      </div>
    </div>
  </section>
</template>
