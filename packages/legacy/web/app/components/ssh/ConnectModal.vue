<script setup lang="ts">
import { cloudInstanceId, type ActiveSshHost } from '~/lib/ssh'
import { useFormSubmission } from '~/composables/forms/useFormSubmission'
import { SshHostKeyStatus, type SshHost, type CheckSshHostKeyResponse, type ConnectSshHostResponse } from '~/gen/harness/agent/v1/ssh_hosts_pb'

const props = defineProps<{ host: SshHost | ActiveSshHost }>()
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
    stages.value = []
    code.value = undefined
    const instance = cloudInstanceId(id.value)
    if (instance) {
      await ssh.connectCloud(instance, lifetime.signal)
      if (!lifetime.signal.aborted) ssh.enter({ hostId: id.value, name: title.value })
      return
    }
    const result = await ssh.checkKey(id.value, lifetime.signal, forget)
    if (lifetime.signal.aborted) return
    check.value = result
    if (result.status === SshHostKeyStatus.VERIFIED) await methods.connect()
  },
  async trust() {
    if (!check.value || lifetime.signal.aborted) return
    try {
      await methods.connect(check.value.fingerprint)
    } catch (cause) {
      if (lifetime.signal.aborted) return
      // A changed key needs review. A failed tunnel must not start another login.
      check.value = undefined
      const result = await ssh.checkKey(id.value, lifetime.signal)
      if (lifetime.signal.aborted) return
      check.value = result
      if (result.status === SshHostKeyStatus.VERIFIED) throw cause
    }
  },
  async connect(fingerprint?: string) {
    if (lifetime.signal.aborted) return
    stages.value = []
    code.value = undefined
    const hostId = await ssh.connect(id.value, (stage) => {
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

const id = computed<string>(() => 'hostId' in props.host ? props.host.hostId : props.host.id)
const title = computed<string>(() => props.host.name || ('destination' in props.host ? props.host.destination : props.host.hostId))
const { submit, run, pending: busy, error } = useFormSubmission(methods.verify)

void submit()
onBeforeUnmount(() => lifetime.abort())
</script>

<template>
  <UiModal
    :open="!state.closing"
    :label="tt('Connect to {0}', [title])"
    data-settings-controls
    class="max-h-full w-full max-w-lg overflow-hidden bg-default text-xs"
    appear
    @after-leave="emit('close')"
    @dismiss="methods.cancel"
  >
    <header class="dialog-head">
      <h2 class="dialog-title">
        {{ tt('Connect to {0}', [title]) }}
      </h2>
      <UiIconButton
        icon="close"
        :label="tt('Close')"
        @click="methods.cancel"
      />
    </header>
    <div class="dialog-body flex flex-col gap-3">
      <div
        v-if="!check && !error"
        class="flex justify-center"
      >
        <UiLoader variant="inline" />
      </div>

      <div
        v-if="check?.status === SshHostKeyStatus.UNKNOWN"
        class="flex flex-col gap-2"
        role="group"
        :aria-label="tt('New host key')"
      >
        <p class="m-0 text-toned">
          {{ tt('First connection to this host. Check the fingerprint with its owner before connecting. A mismatch could mean someone is intercepting the connection.') }}
        </p>
        <code
          v-for="f in check.fingerprints"
          :key="f"
          class="set-tile break-all p-3 font-mono text-[12px] text-strong select-all"
        >{{ f }}</code>
        <div class="mt-2 flex flex-row-reverse flex-wrap gap-2">
          <UiButton
            size="md"
            variant="primary"
            :disabled="busy"
            @click="run(methods.trust)"
          >
            {{ tt('Trust key and connect') }}
          </UiButton>
          <UiButton
            size="md"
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
        <div class="mt-2 flex flex-row-reverse flex-wrap gap-2">
          <UiButton
            v-if="!state.confirmForget"
            size="md"
            :disabled="busy"
            @click="state.confirmForget = true"
          >
            {{ tt('Forget the old key…') }}
          </UiButton>
          <UiButton
            v-else
            size="md"
            tone="danger"
            :disabled="busy"
            @click="run(() => methods.verify(true))"
          >
            {{ tt('Forget and recheck') }}
          </UiButton>
          <UiButton
            size="md"
            @click="methods.cancel"
          >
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
        v-if="code && busy"
        class="set-tile flex flex-col gap-2 p-4"
        role="status"
      >
        <span class="text-toned">{{ tt('Confirm this code to sign the client on that machine in:') }}</span>
        <code class="font-mono text-[14px] text-strong select-all">{{ code.userCode }}</code>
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
    </div>
    <div
      v-if="check?.status !== SshHostKeyStatus.UNKNOWN && check?.status !== SshHostKeyStatus.CHANGED"
      class="dialog-actions"
    >
      <UiButton
        size="md"
        @click="methods.cancel"
      >
        {{ busy && stages.length ? tt('Stop') : tt('Close') }}
      </UiButton>
      <UiButton
        v-if="!busy && (error || check?.status !== SshHostKeyStatus.VERIFIED)"
        size="md"
        variant="primary"
        @click="submit"
      >
        {{ tt('Retry') }}
      </UiButton>
    </div>
  </UiModal>
</template>
