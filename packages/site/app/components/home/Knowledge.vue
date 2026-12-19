<script setup lang="ts">
const { tt } = useLanguage()
const sources = [
  {
    name: 'Confluence',
    icon: 'i-simple-icons-confluence',
    title: () => tt('Performance targets'),
    text: () => tt('For mobile checkout, keep p95 under 500 ms. Include both median and p95 in release reports.')
  },
  {
    name: 'Linear',
    icon: 'i-simple-icons-linear',
    title: () => tt('Release checklist'),
    text: () => tt('Attach the checkout report and flag any p95 regression before rollout.')
  },
  {
    name: 'YouTrack',
    icon: 'i-simple-icons-jetbrains',
    title: () => tt('Testing on mobile'),
    text: () => tt('Measure checkout p95 on a slow mobile connection with a full cart.')
  }
]
const state = ref<{ query?: string, source?: string }>({ query: 'p95' })

function highlight(text: string) {
  const query = state.value.query?.trim()
  if (!query) return [text]
  const parts: string[] = []
  const content = text.toLowerCase()
  let offset = 0
  for (let index = content.indexOf(query.toLowerCase()); index >= 0; index = content.indexOf(query.toLowerCase(), offset)) {
    parts.push(text.slice(offset, index), text.slice(index, index + query.length))
    offset = index + query.length
  }
  return [...parts, text.slice(offset)]
}

const matches = computed<typeof sources>(() => sources.filter(source =>
  [source.name, source.title(), source.text()].some(value => value.toLowerCase().includes(state.value.query?.trim().toLowerCase() ?? ''))
))
const current = computed(() => matches.value.find(source => source.name === state.value.source) ?? matches.value[0])
</script>

<template>
  <div class="space-y-2 self-start">
    <h3 class="demo-title">{{ tt('Find answers in team docs.') }}</h3>
    <p class="leading-relaxed text-zinc-300">{{ tt('Your agent can search shared notes and read the original page in Confluence, Linear or YouTrack.') }}</p>
  </div>
  <div class="mb-5 self-start bg-zinc-900">
    <label class="flex items-center gap-3 bg-zinc-800 px-4 py-3">
      <UIcon name="i-lucide-search" class="size-5 shrink-0 text-blue-300" />
      <input v-model="state.query" :aria-label="tt('Search')" :placeholder="tt('Search')" type="search" class="min-w-0 flex-1" maxlength="80" @input="state.source = undefined">
      <span class="text-xs text-zinc-400">{{ matches.length }}/{{ sources.length }}</span>
    </label>
    <div v-if="current" class="grid sm:grid-cols-3">
      <div class="grid grid-cols-3 sm:grid-cols-1">
        <button
          v-for="source in matches"
          :key="source.name"
          type="button"
          :aria-pressed="source === current"
          class="flex flex-col items-center justify-center gap-1 px-1 py-3 text-xs hover:bg-zinc-800 aria-pressed:bg-azure sm:flex-row sm:justify-start sm:gap-3 sm:px-4 sm:text-sm"
          @click="state.source = source.name"
        >
          <UIcon :name="source.icon" class="size-4 shrink-0" />
          {{ source.name }}
        </button>
      </div>
      <div class="bg-white p-5 text-ink sm:col-span-2" aria-live="polite">
        <div class="flex items-center gap-2 text-xs text-mutedcopy">
          <UIcon name="i-lucide-file-text" />checkout / {{ current.name }}
        </div>
        <h4 class="my-2 text-xl font-medium tracking-tight">{{ current.title() }}</h4>
        <p class="text-sm leading-6">
          <template v-for="(part, index) in highlight(current.text())" :key="index">
            <mark v-if="index % 2" class="bg-blue-200 px-1 text-ink">{{ part }}</mark>
            <template v-else>{{ part }}</template>
          </template>
        </p>
      </div>
    </div>
    <button v-else type="button" class="w-full p-6 text-blue-300 hover:bg-zinc-800" @click="state.query = undefined">
      {{ tt('No matches. Show all documents.') }}
    </button>
  </div>
</template>
