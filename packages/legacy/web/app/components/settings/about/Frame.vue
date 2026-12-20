<script setup lang="ts">
import { useAboutActions } from '~/composables/settings/useAboutActions'
import { useAboutVersions } from '~/composables/settings/useAboutVersions'

defineProps<{ serverOnly?: boolean }>()
const { desktop, copied, diagCopied, diagError, copyCommands, diagnostics } = useAboutActions()
const { update, facts, release, connected } = useAboutVersions()

const LINKS = [
  { label: tt('Website'), detail: 'harness.xlsft.com', url: 'https://harness.xlsft.com', icon: 'globe' },
  { label: tt('Source code'), detail: 'github.com/xlsft/harness', url: 'https://github.com/xlsft/harness', icon: 'code' },
  { label: tt('Self-host the server'), detail: 'deploy guide', url: 'https://github.com/xlsft/harness/tree/main/deploy', icon: 'box' },
  { label: tt('Report an issue'), detail: 'GitHub issues', url: 'https://github.com/xlsft/harness/issues', icon: 'flag' }
] as const
</script>

<template>
  <div class="flex flex-col gap-8">
    <div class="relative flex flex-col items-start gap-5 overflow-hidden border border-default bg-surface px-6 py-7">
      <AppMascot
        aria-hidden="true"
        class="absolute right-5 bottom-0 max-sm:hidden"
      />
      <div class="flex items-center gap-2">
        <AppBrand>
          <UiWordmark class="h-[30px] w-auto text-strong" />
        </AppBrand>
        <AppBuild />
      </div>
      <div class="flex flex-col gap-2">
        <h2 class="m-0 text-[17px] font-semibold text-strong">
          {{ tt('Your workflow, unbounded.') }}
        </h2>
        <p class="m-0 max-w-[460px] text-[12.5px] leading-[1.6] text-toned">
          {{ tt('The coding agent you already know, with any model and a server you own.') }}
        </p>
      </div>
    </div>

    <dl class="m-0 grid grid-cols-2 gap-2 [&>*]:set-tile max-sm:grid-cols-1">
      <div
        v-for="f in facts"
        :key="f.label"
        class="flex flex-col gap-1 px-4 py-3"
      >
        <dt class="text-[11px] text-muted">
          {{ f.label }}
        </dt>
        <dd class="m-0 truncate text-[12.5px] text-strong tabular-nums">
          {{ f.value }}
        </dd>
      </div>
    </dl>

    <div
      v-if="desktop && (update.phase.value !== 'idle' || update.unavailable.value)"
      class="set-tile flex flex-col gap-3 px-4 py-3"
    >
      <p
        v-if="update.phase.value === 'idle'"
        class="m-0 text-[11.5px] text-muted"
      >
        {{ tt('This app can\'t update itself: {0}.', [update.unavailable.value]) }}
      </p>
      <template v-else>
        <div class="flex items-center gap-3">
          <span class="min-w-0 flex-1 truncate text-[12.5px] text-strong">
            {{ tt('{0} · v{1}', [update.phase.value === 'installed' ? tt('Restart to finish updating') : tt('Update available'), update.version.value]) }}
          </span>
          <UiButton
            v-if="update.phase.value === 'installed'"
            size="md"
            @click="update.restart()"
          >
            {{ tt('Restart') }}
          </UiButton>
          <UiButton
            v-else
            size="md"
            :disabled="update.phase.value === 'installing'"
            @click="update.install()"
          >
            {{ update.phase.value === 'installing' ? tt('Downloading…') : tt('Update') }}
          </UiButton>
        </div>
        <p
          v-if="update.error.value"
          class="m-0 text-[11.5px] text-bad select-text"
        >
          {{ update.error.value }}
        </p>
        <div
          v-if="update.notes.value"
          class="max-h-56 overflow-auto"
        >
          <MarkdownBlock :text="update.notes.value" />
        </div>
      </template>
    </div>

    <p
      v-if="desktop && update.held.value.version"
      class="m-0 border border-default px-4 py-3 text-[11.5px] text-muted"
    >
      {{ tt('v{0} is available, but your administrator allows versions up to {1}, so this app isn\'t offered it.', [update.held.value.version, update.held.value.max]) }}
    </p>

    <div
      v-if="release"
      class="set-tile flex flex-col gap-3 px-4 py-3"
    >
      <div class="flex items-center gap-3">
        <span class="min-w-0 flex-1 truncate text-[12.5px] text-strong">
          {{ tt('Server {0} · {1} is available', [release.version, release.tag]) }}
        </span>
        <AppExternalLink
          as="button"
          class="text-[11.5px] text-muted hover:text-strong"
          :href="release.url"
        >
          {{ tt('What\'s new') }}
        </AppExternalLink>
      </div>
      <template v-if="release.commands">
        <p class="m-0 text-[11.5px] text-muted">
          {{ tt('The server doesn\'t update itself. On its host:') }}
        </p>
        <pre class="m-0 overflow-x-auto bg-surface p-3 text-[11.5px] leading-[1.6] text-strong">{{ release.commands }}</pre>
        <div>
          <UiButton
            size="md"
            @click="copyCommands(release.commands)"
          >
            {{ copied ? tt('Copied') : tt('Copy commands') }}
          </UiButton>
        </div>
      </template>
      <p
        v-else
        class="m-0 text-[11.5px] text-muted"
      >
        {{ tt('Your server\'s admin updates it.') }}
      </p>
    </div>

    <div
      v-if="connected && !serverOnly"
      class="flex flex-col"
    >
      <h3 class="m-0 text-[13px] font-semibold text-strong">
        {{ tt('Troubleshooting') }}
      </h3>
      <div class="set-tile mt-3 flex flex-col gap-3 p-4">
        <p class="set-desc">
          {{ tt('The client keeps a log on this machine. The diagnostics report has versions, sync and the tools each open session offers its model, without tokens or messages.') }}
        </p>
        <div class="flex flex-wrap gap-2">
          <UiButton
            size="md"
            @click="diagnostics('copy')"
          >
            {{ diagCopied ? tt('Copied') : tt('Copy diagnostics') }}
          </UiButton>
          <UiButton
            v-if="desktop"
            size="md"
            @click="diagnostics('logs')"
          >
            {{ tt('Open logs folder') }}
          </UiButton>
        </div>
        <p
          v-if="diagError"
          class="m-0 text-[11.5px] text-bad select-text"
        >
          {{ diagError }}
        </p>
      </div>
    </div>

    <SettingsAboutDoctor />

    <div class="flex flex-col">
      <h3 class="m-0 text-[13px] font-semibold text-strong">
        {{ tt('Links') }}
      </h3>
      <p class="set-sub">
        {{ tt('Find project resources and support.') }}
      </p>
      <div class="set-list">
        <AppExternalLink
          v-for="l in LINKS"
          :key="l.url"
          as="button"
          class="set-tile group flex min-h-12 items-center gap-3 px-4 text-left hover:bg-hover"
          :href="l.url"
        >
          <UiIcon
            :name="l.icon"
            class="text-muted group-hover:text-strong"
          />
          <span class="text-[12.5px] text-strong">{{ l.label }}</span>
          <span class="min-w-0 flex-1 truncate text-[11.5px] text-muted">{{ l.detail }}</span>
          <UiIcon
            name="arrow-up-right"
            :size="13"
            class="text-muted group-hover:text-strong"
          />
        </AppExternalLink>
      </div>
    </div>

    <p class="m-0 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted">
      <span>{{ tt('Made by') }}</span>
      <AppExternalLink
        as="button"
        class="text-strong hover:text-accent"
        href="https://github.com/xlsft"
      >
        {{ tt('xlsft') }}
      </AppExternalLink>
      <span>·</span>
      <span>{{ tt('MIT License') }}</span>
      <span>·</span>
      <span>© 2026</span>
    </p>
  </div>
</template>
