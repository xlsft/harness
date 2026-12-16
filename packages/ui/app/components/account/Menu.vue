<script setup lang="ts">
import { storeToRefs } from 'pinia'
import { useConnectionStore } from '~/stores/connection.store'
import { useAccountSwitcher } from '~/composables/account/useAccountSession'
import { User_Role } from '~/gen/harness/auth/v1/auth_pb'
import { resolveAvatar } from '~/lib/account/avatar'
import { errorText } from '~/lib/error'

const emit = defineEmits<{ navigate: [] }>()

const store = useSessionStore()
const settings = useSettingsModal()
const toast = useToast()
const account = useAccountStore()
const connection = useConnectionStore()
const { profile } = storeToRefs(account)
const state = ref<{ open?: boolean, confirmSignOut?: boolean }>({})
const server = ref<string>()
const open = computed<boolean>({
  get: () => !!state.value.open,
  set(visible) {
    state.value.open = visible || undefined
    if (visible) server.value = undefined
    else state.value.confirmSignOut = undefined
  }
})
const { desktop, host, choices, managed, state: switching, switchTo, openServer, signOut } = useAccountSwitcher(open)

const methods = {
  openSettings(section?: string) {
    open.value = false
    emit('navigate')
    settings.open(section)
  },
  async confirmLogout() {
    if (!state.value.confirmSignOut) {
      state.value.confirmSignOut = true
      return
    }
    open.value = false
    try {
      await signOut()
    } catch (err) {
      toast.add({ title: tt('Could not sign out'), description: errorText(err), color: 'error' })
    }
  }
}

const displayName = computed<string>(() => profile.value?.name || store.account.name || store.userEmail.split('@')[0] || tt('Not signed in'))

watch(() => connection.version, () => account.load(), { immediate: true })
</script>

<template>
  <UiMenu
    v-model:open="open"
    :label="tt('Account')"
    side="top"
    align="start"
    size="lg"
  >
    <template #trigger>
      <button
        type="button"
        :aria-label="tt('Account menu')"
        :title="store.userEmail"
        class="-ml-1.5 flex h-7 min-w-0 cursor-pointer items-center gap-2 px-1.5 text-left hover:bg-hover"
        :class="open ? 'bg-hover' : ''"
      >
        <UiAvatar
          :src="resolveAvatar(profile)"
          :name="displayName"
          :seed="profile?.username || store.userEmail"
        />
        <span class="flex min-w-0 items-baseline gap-1.5">
          <!-- The host gives way first, then the name. -->
          <span class="min-w-[4ch] truncate text-[12px] text-strong">{{ displayName }}</span>
          <span
            v-if="host"
            class="min-w-0 shrink-[9999] truncate text-[10.5px] text-muted"
          >{{ host }}</span>
        </span>
        <UiIcon
          name="down"
          :size="11"
          class="shrink-0 text-muted"
        />
      </button>
    </template>
    <div class="flex flex-col gap-0.5 px-[9px] pt-1 pb-2">
      <span class="truncate text-strong">{{ displayName }}</span>
      <span
        v-if="store.userEmail"
        class="truncate text-[11.5px] text-muted"
      >{{ store.userEmail }}</span>
      <span
        v-if="host"
        class="truncate text-[11.5px] text-muted"
      >{{ host }}</span>
      <span
        v-if="profile?.groups?.length"
        class="mt-1 flex flex-wrap gap-1"
      >
        <UiGroupChip
          v-for="g in profile.groups"
          :key="g"
          :name="g"
        />
      </span>
    </div>
    <div class="my-1 h-px bg-line-strong" />
    <UiMenuItem
      icon="lock"
      @click="methods.openSettings('account')"
    >
      {{ tt('Account') }}
    </UiMenuItem>
    <UiMenuItem
      icon="chart"
      @click="methods.openSettings('usage')"
    >
      {{ tt('Usage') }}
    </UiMenuItem>
    <UiMenuItem
      v-if="profile ? profile.role === User_Role.ADMIN : store.account.role === 'admin'"
      icon="list"
      @click="methods.openSettings('users')"
    >
      {{ tt('Users') }}
    </UiMenuItem>
    <UiMenuItem
      icon="settings"
      kbd="meta+,"
      @click="methods.openSettings()"
    >
      {{ tt('Settings') }}
    </UiMenuItem>
    <div class="my-1 h-px bg-line-strong" />
    <UiMenuItem
      v-if="store.account.server"
      icon="arrow-up-right"
      @click="openServer"
    >
      {{ tt('Open in browser') }}
    </UiMenuItem>
    <UiMenuItem
      icon="info"
      @click="methods.openSettings('about')"
    >
      {{ tt('About and updates') }}
    </UiMenuItem>
    <template v-if="desktop">
      <div class="my-1 h-px bg-line-strong" />
      <div
        v-if="!managed && choices.length"
        role="group"
        :aria-label="tt('Accounts')"
      >
        <button
          v-for="a in choices"
          :key="a.server + a.email"
          type="button"
          role="menuitemradio"
          :aria-checked="a.current"
          :disabled="switching.pending || a.current"
          class="flex w-full items-center gap-2 px-[9px] py-1.5 text-left enabled:hover:bg-raised disabled:cursor-default"
          @click="switchTo(a.server)"
        >
          <UiAvatar
            :name="a.name || a.email"
            :seed="a.email"
          />
          <span class="flex min-w-0 flex-1 flex-col">
            <span class="truncate text-strong">{{ a.name || a.email }}</span>
            <span class="truncate text-[11px] text-muted">{{ a.name ? `${a.email} · ${a.host}` : a.host }}</span>
          </span>
          <UiIcon
            v-if="a.current"
            name="check"
            :size="14"
            class="shrink-0 text-accent"
          />
        </button>
      </div>
      <form
        v-if="!managed"
        class="px-[9px] py-1"
        @submit.prevent="switchTo(server ?? '')"
      >
        <input
          v-model="server"
          type="text"
          inputmode="url"
          spellcheck="false"
          autocomplete="url"
          :disabled="switching.pending"
          :aria-label="tt('Sign in to another server')"
          :placeholder="tt('Another server, then Enter')"
          class="h-7 w-full border border-accented bg-surface px-2 text-[12px] text-strong outline-none placeholder:text-dimmed focus:border-accent"
        >
      </form>
      <p
        v-if="switching.error"
        role="alert"
        class="m-0 px-[9px] py-1 text-[11.5px] text-bad"
      >
        {{ switching.error }}
      </p>
      <UiMenuItem
        icon="arrow-left"
        danger
        @click="methods.confirmLogout"
      >
        {{ state.confirmSignOut ? tt('Sign out? Click again') : tt('Sign out') }}
      </UiMenuItem>
    </template>
  </UiMenu>
</template>
