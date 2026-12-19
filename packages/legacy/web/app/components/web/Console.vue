<script setup lang="ts">
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { useWebConsole } from '~/composables/platform/useWebConsole'

const props = defineProps<{ error?: string }>()
const { state, form, command, signInPath, signOut, connect } = useWebConsole()
const { submit, pending, error: signOutError } = useFormSubmission(signOut)
</script>

<template>
  <div class="flex h-svh min-h-0 flex-col bg-default">
    <header class="flex h-12 shrink-0 items-center gap-3 border-b border-line px-5">
      <AppBrand>
        <UiWordmark class="h-[18px] w-auto text-strong" />
      </AppBrand>
      <span class="flex-1" />
      <template v-if="state.email !== undefined">
        <span class="truncate text-[12px] text-muted select-all">{{ state.email }}</span>
        <UiButton
          size="sm"
          :disabled="pending"
          @click="submit"
        >
          {{ signOutError ? tt('Retry') : tt('Sign out') }}
        </UiButton>
      </template>
    </header>

    <p
      v-if="signOutError"
      role="alert"
      class="mx-5 text-xs text-bad"
    >
      {{ tt('Could not sign out') }} · {{ signOutError }}
    </p>
    <UiLoader v-if="state.checking" />

    <div
      v-else
      class="min-h-0 flex-1 overflow-y-auto"
    >
      <div class="mx-auto flex w-full max-w-[920px] flex-col gap-6 px-5 py-6">
        <section
          :aria-label="tt('Connect a client')"
          class="flex flex-col gap-3 border border-default p-4"
        >
          <h1 class="m-0 text-[15px] font-semibold text-strong">
            {{ tt('Connect a client to work with agents') }}
          </h1>
          <p class="m-0 text-[12.5px] leading-[1.6] text-toned">
            {{ tt('The server never runs code: sessions, tools and files live on a client on your machine, or one you can reach. Start it with this page\'s address allowed, then give this tab its address and token. The page talks to the client from your browser; the token stays in this tab.') }}
          </p>
          <code class="border border-default bg-raised px-2 py-1.5 font-mono text-[12px] break-all text-strong select-all">{{ command }}</code>
          <p
            v-if="props.error"
            role="alert"
            class="m-0 border border-bad px-3 py-2 text-[12px] text-bad"
          >
            {{ tt('Could not reach that client: {0}. Is it running, with this page\'s address allowed?', [props.error.replace(/^\[\w+\]\s*/, '')]) }}
          </p>
          <form
            class="grid grid-cols-[1fr_1fr_auto] items-end gap-2 max-sm:grid-cols-1"
            @submit.prevent="connect"
          >
            <label class="flex flex-col gap-1 text-[11.5px] text-muted">{{ tt('Client address') }}
              <UiInput
                v-model="form.url"
                required
                spellcheck="false"
                autocomplete="off"
                size="regular"
              />
            </label>
            <label class="flex flex-col gap-1 text-[11.5px] text-muted">{{ tt('Token (it prints it at start)') }}
              <UiInput
                v-model="form.token"
                type="password"
                required
                autocomplete="off"
                size="regular"
              />
            </label>
            <UiButton
              size="md"
              variant="primary"
              type="submit"
            >
              {{ tt('Connect') }}
            </UiButton>
          </form>
        </section>

        <template v-if="state.email !== undefined">
          <section
            :aria-label="tt('Without a client')"
            class="flex min-h-[560px] flex-col overflow-hidden border border-default"
          >
            <h2 class="m-0 border-b border-line px-4 py-2.5 text-[13px] font-semibold text-strong">
              {{ tt('Without a client: your account and this server\'s administration') }}
            </h2>
            <SettingsPage server-only />
          </section>
        </template>
        <section
          v-else
          class="flex flex-col items-start gap-3 border border-default p-4"
        >
          <h2 class="m-0 text-[15px] font-semibold text-strong">
            {{ tt('Sign in for what needs no client') }}
          </h2>
          <p class="m-0 text-[12.5px] leading-[1.6] text-toned">
            {{ tt('Your account, two-factor sign-in, your usage and, depending on your role, users, single sign-on, the audit log, quotas and policy.') }}
          </p>
          <a
            :href="signInPath"
            class="flex h-8 items-center bg-accent px-3 text-[12.5px] text-on-accent no-underline"
          >{{ tt('Sign in') }}</a>
        </section>
      </div>
    </div>
  </div>
</template>
