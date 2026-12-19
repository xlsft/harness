<script setup lang="ts">
import { useModelStore } from '~/stores/model.store'

const { tt } = useLanguage()
const model = useModelStore()
</script>

<template>
  <section class="gutter pt-20 pb-14 lg:pt-24 lg:pb-20">
    <div class="word relative" :data-model="model.state.index">
      <h1 class="sr-only">Harness</h1>
      <svg aria-hidden="true" viewBox="0 0 1200 290" class="block w-full overflow-visible" fill="currentColor">
        <text x="-7" y="265" textLength="1200" lengthAdjust="spacingAndGlyphs">harness</text>
      </svg>
      <div class="selection absolute">
        <UDropdownMenu
          :items="model.models.map((item, index) => ({ label: item.name, icon: item.icon, onSelect: () => model.select(index) }))"
          :content="{ align: 'end' }"
        >
          <button type="button" class="picker" :aria-label="tt('Choose a model') + ' · ' + model.active.name">
            <UIcon :name="model.active.icon" class="size-5" />
            {{ model.active.name }}
            <UIcon name="i-lucide-chevron-down" class="size-4" />
          </button>
        </UDropdownMenu>
      </div>
    </div>
    <div class="mt-9 flex flex-col gap-8 lg:mt-14 xl:flex-row xl:items-end xl:justify-between">
      <div>
        <h2 class="text-2xl font-medium tracking-tighter sm:text-3xl xl:text-4xl">
          {{ tt('An open-source coding agent for any model.') }}
        </h2>
        <p class="mt-4 max-w-3xl text-base leading-relaxed tracking-tight text-mutedcopy xl:text-lg">
          {{ tt('Harness edits your code, runs tests and fixes bugs on your Mac. The app needs a Harness server — yours or your team’s. It keeps sessions in sync across devices.') }}
        </p>
      </div>
      <div class="flex shrink-0 flex-wrap gap-3">
        <UButton
          to="#install"
          icon="i-lucide-server"
          class="cta bg-ink text-white hover:bg-zinc-800"
        >
          {{ tt('Get started') }}
        </UButton>
        <UButton
          to="#enterprise"
          icon="i-lucide-building-2"
          class="cta bg-white text-ink border border-line hover:bg-zinc-100"
        >
          {{ tt('For companies') }}
        </UButton>
      </div>
    </div>
  </section>
</template>
