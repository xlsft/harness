<script setup lang="ts">
import { useCopyText } from '~/composables/platform/useCopyText'
import { useAcpRegistry } from '~/composables/settings/useAcpRegistry'
import { AcpAuthMethod_Kind, AcpAuthState, AcpModelsStatus, type AcpAgent } from '~/lib/acp/types'
import { formatPercent, formatResetIn } from '~/lib/limits/format'

const copyText = useCopyText({ color: 'neutral' })
const {
  filter, loading, offline, error, installed, others, pendingLogin, pending, progress,
  load, install, authenticate, uninstall
} = useAcpRegistry()
const browsing = ref<boolean>(false)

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
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
      :dismiss-label="tt('Dismiss')"
      @dismiss="error = ''"
    >
      {{ error }}
    </UiNotice>
    <p
      v-if="loading"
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
          <UiMonogram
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
            v-if="a.updateAvailable && !progress.has(a.id)"
            size="sm"
            :disabled="pending.has(a.id)"
            @click="install(a.id, true)"
          >
            {{ tt('Update to {0}', [a.latestVersion]) }}
          </UiButton>
          <UiButton
            size="sm"
            tone="danger"
            :disabled="pending.has(a.id)"
            @click="uninstall(a.id)"
          >
            {{ tt('Uninstall') }}
          </UiButton>
        </div>

        <div
          v-if="progress.has(a.id)"
          class="flex items-center gap-2 py-2 pr-3 pl-[52px] text-[11.5px] text-muted"
        >
          <span class="min-w-0 flex-1 truncate">{{ progress.get(a.id)!.text }}</span>
          <span class="h-1 w-[110px] bg-raised"><span
            class="block h-full bg-accent"
            :style="{ width: `${progress.get(a.id)!.percent}%` }"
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
              :disabled="pending.has(a.id)"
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
                :disabled="pending.has(a.id)"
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

      <UiDisclosureRow
        :expanded="browsing"
        :class="installed.length > 0 && 'border-t border-default'"
        @toggle="browsing = !browsing"
      >
        <template #summary>
          <UiMonogram
            icon="plus"
            dim
          />
          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
            <span class="text-[12.5px] text-strong">{{ tt('Add an agent') }}</span>
            <span class="truncate text-[11.5px] text-muted">{{ tt('{0} in the ACP registry', [others.length]) }}<template v-if="offline">
              {{ tt('· offline, from the cache') }}
            </template></span>
          </span>
        </template>
        <UiInput
          v-model="filter"
          size="regular"
          :placeholder="tt('Filter agents')"
          :aria-label="tt('Filter agents')"
          class="w-full bg-default"
        />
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
            <UiMonogram
              v-else
              :text="a.name.slice(0, 2).toUpperCase()"
              dim
            />
            <span class="flex min-w-0 flex-1 flex-col gap-0.5">
              <span class="flex items-center gap-2 text-strong">{{ a.name }}<span class="text-[11px] text-muted">{{ a.latestVersion }}</span></span>
              <span class="truncate text-[11.5px] text-muted">{{ a.available ? a.description : a.unavailableReason }}</span>
            </span>
            <span
              v-if="progress.has(a.id)"
              class="h-1 w-[90px] shrink-0 bg-raised"
            ><span
              class="block h-full bg-accent"
              :style="{ width: `${progress.get(a.id)!.percent}%` }"
            /></span>
            <UiButton
              v-else
              size="sm"
              :disabled="!a.available || pending.has(a.id)"
              @click="install(a.id)"
            >
              {{ tt('Install') }}
            </UiButton>
          </li>
        </ul>
      </UiDisclosureRow>
    </div>
  </section>
</template>
