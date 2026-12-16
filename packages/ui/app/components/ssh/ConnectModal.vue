<script setup lang="ts">
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { SshHostKeyStatus, type SshHost, type CheckSshHostKeyResponse, type ConnectSshHostResponse } from '~/gen/harness/agent/v1/ssh_hosts_pb'

const props = defineProps<{ host: SshHost }>()
const emit = defineEmits<{ close: [] }>()
const ssh = useSshStore()
const lifetime = new AbortController()
const state = ref<{ closing?: boolean, confirmForget?: boolean }>({})
const check = ref<CheckSshHostKeyResponse>()
const stages = ref<ConnectSshHostResponse[]>([])
const code = ref<ConnectSshHostResponse>()

const methods = {
  async verify(forget = false) {
    if (lifetime.signal.aborted) return
    state.value.confirmForget = undefined
    const result = await ssh.checkKey(props.host.id, lifetime.signal, forget)
    if (lifetime.signal.aborted) return
    check.value = result
    if (result.status === SshHostKeyStatus.VERIFIED) await methods.connect()
  },
  async trust() {
    if (!check.value || lifetime.signal.aborted) return
    try {
      await methods.connect(check.value.fingerprint)
    } catch {
      // The key may have changed during confirmation. Recheck before any retry.
      await methods.verify()
    }
  },
  async connect(fingerprint?: string) {
    if (lifetime.signal.aborted) return
    stages.value = []
    code.value = undefined
    const hostId = await ssh.connect(props.host.id, (stage) => {
      if (lifetime.signal.aborted) return
      stages.value.push(stage)
      if (stage.userCode) code.value = stage
      else if (stage.stage !== 'sign_in') code.value = undefined
    }, lifetime.signal, fingerprint)
    if (!lifetime.signal.aborted) ssh.enter({ hostId, name: title.value })
  },
  cancel() {
    lifetime.abort()
    state.value.closing = true
  }
}

const title = computed<string>(() => props.host.name || props.host.destination)
const { submit, run, pending: busy, error } = useFormSubmission(methods.verify)

void submit()
onBeforeUnmount(() => lifetime.abort())
</script>

<template>
  <UiModal
    :open="!state.closing"
    :label="tt('Connect to {0}', [title])"
    class="max-h-full w-[min(520px,100%)] gap-3 overflow-auto bg-raised p-5 text-[12.5px]"
    appear
    @after-leave="emit('close')"
    @dismiss="methods.cancel"
  >
    <h2 class="m-0 text-[14px] font-semibold text-strong">
      {{ tt('Connect to {0}', [title]) }}
    </h2>

    <div
      v-if="check?.status === SshHostKeyStatus.UNKNOWN"
      class="flex flex-col gap-2"
      role="group"
      :aria-label="tt('New host key')"
    >
      <p class="m-0 text-toned">
        {{ tt('This host has not been seen before. Compare its key with what the host\'s owner gives you before going on: a wrong key means someone may be in between.') }}
      </p>
      <code
        v-for="f in check.fingerprints"
        :key="f"
        class="break-all bg-surface px-2 py-1 font-mono text-[12px] text-strong"
      >{{ f }}</code>
      <div class="flex gap-2">
        <UiButton
          variant="primary"
          :disabled="busy"
          @click="run(methods.trust)"
        >
          {{ tt('The key is right, connect') }}
        </UiButton>
        <UiButton
          :disabled="busy"
          @click="methods.cancel"
        >
          {{ tt('Cancel') }}
        </UiButton>
      </div>
    </div>

    <div
      v-else-if="check?.status === SshHostKeyStatus.CHANGED"
      class="flex flex-col gap-2"
      role="alert"
    >
      <p class="m-0 font-medium text-bad">
        {{ tt('This host\'s key has changed.') }}
      </p>
      <p class="m-0 text-toned">
        {{ tt('Either the machine was reinstalled, or someone is intercepting the connection. Nothing was sent to it. Only go on if you know the reason. A key kept in your own ~/.ssh/known_hosts has to be removed there.') }}
      </p>
      <div class="flex gap-2">
        <UiButton
          v-if="!state.confirmForget"
          :disabled="busy"
          @click="state.confirmForget = true"
        >
          {{ tt('Forget the old key…') }}
        </UiButton>
        <UiButton
          v-else
          tone="danger"
          :disabled="busy"
          @click="run(() => methods.verify(true))"
        >
          {{ tt('Yes, forget it and check again') }}
        </UiButton>
        <UiButton @click="methods.cancel">
          {{ tt('Cancel') }}
        </UiButton>
      </div>
    </div>

    <p
      v-else-if="check && check.status !== SshHostKeyStatus.VERIFIED"
      class="m-0 text-bad"
      role="alert"
    >
      {{ check.error || tt('The host did not answer.') }}
    </p>

    <ol
      v-if="stages.length"
      class="m-0 flex list-none flex-col gap-1 p-0 text-muted"
      aria-live="polite"
    >
      <li
        v-for="(s, i) in stages"
        :key="i"
      >
        {{ s.message }}
      </li>
    </ol>

    <div
      v-if="code"
      class="flex flex-col gap-1 border border-accent p-3"
      role="status"
    >
      <span class="text-toned">{{ tt('Confirm this code to sign the client on that machine in:') }}</span>
      <code class="font-mono text-[14px] text-strong">{{ code.userCode }}</code>
      <AppExternalLink :href="code.verificationUri">
        {{ tt('Open the sign-in page') }}
      </AppExternalLink>
    </div>

    <p
      v-if="!state.closing && error"
      class="m-0 text-bad"
      role="alert"
    >
      {{ error }}
    </p>

    <div class="flex justify-end">
      <UiButton @click="methods.cancel">
        {{ stages.length ? tt('Stop') : tt('Close') }}
      </UiButton>
    </div>
  </UiModal>
</template>
