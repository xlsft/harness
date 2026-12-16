<script setup lang="ts">
import { useAccountMfa } from '~/composables/account/useAccountMfa'
import { useCopyText } from '~/composables/platform/useCopyText'

const copyText = useCopyText()
const { status, action, enrollment, recovery, code, pending, error, start, select, submit } = useAccountMfa()

const fields = computed(() => {
  if (enrollment.value) return { label: tt('Code from the authenticator'), placeholder: '123456', submit: tt('Turn on') }
  if (action.value?.kind === 'disable') return { label: tt('A current code or a recovery code'), placeholder: tt('Code or recovery code'), submit: tt('Turn off') }
  return { label: tt('A current code'), placeholder: tt('Current code'), submit: tt('Replace codes') }
})
</script>

<template>
  <section :aria-label="tt('Two-factor sign-in')">
    <h2 class="set-h mt-8">
      {{ tt('Two-factor sign-in') }}
    </h2>
    <p class="set-sub">
      {{ tt('A code from an authenticator app at sign-in, and when connecting a new device.') }} <template v-if="status?.required">
        {{ tt('Your organization requires it.') }}
      </template>
    </p>
    <UiNotice
      v-if="error"
      variant="error"
      appearance="outline"
      class="mb-3"
    >
      {{ error }}
    </UiNotice>

    <div
      v-if="recovery.length"
      role="status"
      class="mb-3 flex flex-col gap-2 border border-accent px-3 py-2.5 text-[12px]"
    >
      <span class="text-strong">{{ tt('Recovery codes') }}</span>
      <span class="text-muted">{{ tt('Keep them somewhere safe. Each works once if you lose your authenticator, and they are not shown again.') }}</span>
      <ul class="m-0 grid list-none grid-cols-2 gap-x-4 gap-y-0.5 p-0 font-mono text-[12.5px] text-strong select-all">
        <li
          v-for="c in recovery"
          :key="c"
        >
          {{ c }}
        </li>
      </ul>
      <div class="flex gap-2">
        <UiButton
          size="md"
          @click="copyText(recovery.join('\n'))"
        >
          {{ tt('Copy') }}
        </UiButton>
        <UiButton
          size="md"
          variant="ghost"
          tone="muted"
          @click="recovery = []"
        >
          {{ tt('Done') }}
        </UiButton>
      </div>
    </div>

    <UiSettingsRow
      v-if="status && !enrollment"
      :label="status.enabled ? tt('On') : tt('Off')"
      :description="status.enabled ? `${status.recoveryCodesLeft} recovery ${status.recoveryCodesLeft === 1 ? 'code' : 'codes'} left.` : tt('Only your password protects this account.')"
    >
      <div class="flex gap-2">
        <UiButton
          v-if="!status.enabled"
          size="md"
          :disabled="pending"
          @click="start"
        >
          {{ tt('Turn on') }}
        </UiButton>
        <template v-else>
          <UiButton
            size="md"
            :disabled="pending"
            @click="select('regenerate')"
          >
            {{ tt('New recovery codes') }}
          </UiButton>
          <UiButton
            v-if="!status.required"
            size="md"
            tone="danger"
            :disabled="pending"
            @click="select('disable')"
          >
            {{ tt('Turn off') }}
          </UiButton>
        </template>
      </div>
    </UiSettingsRow>
    <form
      v-if="action"
      :class="enrollment ? 'flex flex-col gap-3 border border-default p-3' : 'mt-2'"
      :aria-label="enrollment ? tt('Set up an authenticator') : undefined"
      @submit.prevent="submit"
    >
      <template v-if="enrollment">
        <span class="text-[12px] text-toned">{{ tt('Scan this with your authenticator app, or type the key into it. Then enter the code it shows.') }}</span>
        <div class="flex flex-wrap items-center gap-4">
          <img
            alt=""
            class="size-[164px] bg-white p-2"
            :src="`data:image/svg+xml,${encodeURIComponent(enrollment.qrSvg)}`"
          >
          <code class="min-w-0 flex-1 font-mono text-[12.5px] break-all text-strong select-all">{{ enrollment.secret }}</code>
        </div>
      </template>
      <div class="flex items-center gap-2">
        <UiInput
          v-model="code"
          :inputmode="enrollment ? 'numeric' : undefined"
          :disabled="pending"
          autocomplete="one-time-code"
          :aria-label="fields.label"
          :placeholder="fields.placeholder"
          required
          size="regular"
          class="w-[180px] bg-default"
        />
        <UiButton
          size="md"
          :disabled="pending"
          type="submit"
          :variant="enrollment ? 'primary' : 'outline'"
          :tone="action.kind === 'disable' ? 'danger' : 'default'"
        >
          {{ fields.submit }}
        </UiButton>
        <UiButton
          v-if="enrollment"
          size="md"
          variant="ghost"
          tone="muted"
          :disabled="pending"
          @click="select()"
        >
          {{ tt('Cancel') }}
        </UiButton>
      </div>
    </form>
  </section>
</template>
